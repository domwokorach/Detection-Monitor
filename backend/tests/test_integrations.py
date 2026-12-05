"""TrueLayer sandbox client and import endpoint (HTTP mocked), outbox worker, screening failure path, SSE streams."""
import asyncio
from datetime import datetime, timedelta, timezone
import httpx
import jwt
import pytest
from sqlalchemy import select
from app import worker
from app.config import settings
from app.models import AuditEvent, OutboxEvent, RevokedToken, Transaction
from app.services import screening, truelayer
from app.services.screening import drain


def configure(monkeypatch, client_id='sandbox-test', secret='shh'):
    monkeypatch.setattr(type(settings), '__setattr__', object.__setattr__)
    monkeypatch.setattr(settings, 'truelayer_client_id', client_id)
    monkeypatch.setattr(settings, 'truelayer_client_secret', secret)


# ---- truelayer unit ----------------------------------------------------------------------------------------

def test_config_guards(monkeypatch):
    configure(monkeypatch, client_id='', secret='')
    with pytest.raises(truelayer.TrueLayerError, match='not configured'):
        truelayer.require_sandbox_config()
    configure(monkeypatch, client_id='live-123')
    with pytest.raises(truelayer.TrueLayerError, match='sandbox-'):
        truelayer.require_sandbox_config()


def test_state_binds_to_user_and_rejects_tampering(monkeypatch):
    state = truelayer.make_state('user-1')
    assert truelayer.verify_state(state, 'user-1')
    assert not truelayer.verify_state(state, 'user-2')
    assert not truelayer.verify_state('garbage', 'user-1')
    other_purpose = jwt.encode({'sub': 'user-1', 'purpose': 'login'}, settings.jwt_secret, algorithm='HS256')
    assert not truelayer.verify_state(other_purpose, 'user-1')


def test_auth_url_contains_sandbox_params(monkeypatch):
    configure(monkeypatch)
    url = truelayer.build_auth_url('user-1')
    assert 'client_id=sandbox-test' in url and 'providers=uk-cs-mock' in url and 'state=' in url


def test_map_account_masks_number_and_truncates_name():
    mapped = truelayer.map_account({'account_id': 'a1', 'account_number': {'number': '12345678'}, 'display_name': 'x' * 200})
    assert mapped['account_number_masked'] == '•••• 5678' and len(mapped['holder_name']) == 120
    fallback = truelayer.map_account({'account_id': 'abcd9876'})
    assert fallback['account_number_masked'] == '•••• 9876' and fallback['holder_name'] == 'TrueLayer account'


@pytest.mark.parametrize('raw', [
    {'transaction_id': 't', 'amount': 'abc', 'timestamp': '2025-01-01T00:00:00Z'},
    {'transaction_id': 't', 'amount': '0', 'timestamp': '2025-01-01T00:00:00Z'},
    {'transaction_id': 't', 'amount': '5', 'timestamp': 'not-a-date'},
    {'transaction_id': 't', 'timestamp': '2025-01-01T00:00:00Z'},
])
def test_map_transaction_skips_unscreenable_rows(raw):
    assert truelayer.map_transaction(raw, 'a1') is None


def test_map_transaction_normalises_fields():
    mapped = truelayer.map_transaction({'transaction_id': 't1', 'amount': '-12.346', 'timestamp': '2025-03-01T10:00:00',
                                        'transaction_type': 'CREDIT', 'currency': 'gbp', 'description': 'Salary'}, 'a1')
    assert mapped['direction'] == 'CREDIT' and str(mapped['amount']) == '12.35'
    assert mapped['currency'] == 'GBP' and mapped['counterparty'] == 'Salary'
    assert mapped['occurred_at'].tzinfo is not None and mapped['external_id'] == 'tl-t1'
    debit = truelayer.map_transaction({'transaction_id': 't2', 'amount': '3', 'timestamp': '2025-03-01T10:00:00Z'}, 'a1')
    assert debit['direction'] == 'DEBIT' and debit['counterparty'] == 'Unknown'


def fake_http(monkeypatch, responses):
    """responses: substring of URL -> (status, json)."""
    def respond(method):
        def call(url, **kwargs):
            for needle, (status, body) in responses.items():
                if needle in url:
                    return httpx.Response(status, json=body, request=httpx.Request(method, url))
            raise AssertionError(f'unexpected URL {url}')
        return call
    monkeypatch.setattr(httpx, 'post', respond('POST'))
    monkeypatch.setattr(httpx, 'get', respond('GET'))


def test_exchange_and_fetch_raise_on_upstream_errors(monkeypatch):
    configure(monkeypatch)
    fake_http(monkeypatch, {'/connect/token': (400, {}), '/accounts': (500, {})})
    with pytest.raises(truelayer.TrueLayerError, match='token exchange failed'):
        truelayer.exchange_code('code')
    with pytest.raises(truelayer.TrueLayerError, match='accounts failed'):
        truelayer.fetch_accounts('tok')


# ---- truelayer endpoints -----------------------------------------------------------------------------------

def test_connect_requires_configuration_then_returns_url(system, monkeypatch):
    client, _, headers = system
    configure(monkeypatch, client_id='', secret='')
    assert client.get('/api/truelayer/connect', headers=headers).status_code == 503
    configure(monkeypatch)
    assert 'auth_url' in client.get('/api/truelayer/connect', headers=headers).json()


def import_state(client, headers):
    me = client.get('/api/me', headers=headers).json()
    return truelayer.make_state(me['id'])


def test_import_rejects_bad_state(system, monkeypatch):
    client, _, headers = system
    configure(monkeypatch)
    response = client.post('/api/truelayer/import', json={'code': 'c', 'state': 'forged'}, headers=headers)
    assert response.status_code == 400


def test_import_is_idempotent_and_screenable(system, monkeypatch):
    client, maker, headers = system
    configure(monkeypatch)
    accounts = {'results': [{'account_id': 'tl-acc-1', 'display_name': 'Sandbox current', 'account_number': {'number': '00112233'}}]}
    txs = {'results': [
        {'transaction_id': 'one', 'amount': '-250.00', 'timestamp': '2025-02-01T09:00:00Z', 'description': 'Rent'},
        {'transaction_id': 'bad', 'amount': 'nope', 'timestamp': '2025-02-01T09:00:00Z'},
    ]}
    fake_http(monkeypatch, {'/connect/token': (200, {'access_token': 'tok'}),
                            '/transactions': (200, txs), '/data/v1/accounts': (200, accounts)})
    body = {'code': 'abc', 'state': import_state(client, headers)}
    first = client.post('/api/truelayer/import', json=body, headers=headers)
    assert first.status_code == 200 and first.json() == {'accounts': 1, 'imported': 1, 'skipped': 1}
    again = client.post('/api/truelayer/import', json=body, headers=headers)
    assert again.json() == {'accounts': 1, 'imported': 0, 'skipped': 2}
    with maker() as db:
        assert drain(db) >= 1
        tx = db.scalar(select(Transaction).where(Transaction.external_id == 'tl-one'))
        assert tx.screening_status == 'SCREENED'


def test_import_maps_upstream_failures_to_502(system, monkeypatch):
    client, _, headers = system
    configure(monkeypatch)
    body = {'code': 'abc', 'state': import_state(client, headers)}
    fake_http(monkeypatch, {'/connect/token': (401, {})})
    assert client.post('/api/truelayer/import', json=body, headers=headers).status_code == 502

    def unreachable(*a, **k):
        raise httpx.ConnectError('boom')
    monkeypatch.setattr(httpx, 'post', unreachable)
    response = client.post('/api/truelayer/import', json=body, headers=headers)
    assert response.status_code == 502 and response.json()['detail'] == 'Could not reach TrueLayer'


# ---- screening failure path & worker -----------------------------------------------------------------------

def test_event_is_retried_then_marked_failed_after_max_attempts(system):
    client, maker, headers = system
    payload = dict(external_id='FAIL-01', account_id='acct-personal-03', amount='10.00', currency='GBP', direction='DEBIT',
                   counterparty='X Ltd', country='GB', occurred_at=datetime.now(timezone.utc).isoformat())
    tx_id = client.post('/api/transactions', json=payload, headers=headers).json()['id']
    with maker() as db:
        drain(db, limit=500)  # clear seeded events so the next one in the queue is ours
        event = db.scalar(select(OutboxEvent).where(OutboxEvent.aggregate_id == tx_id))
        event.processed_at = None
        event.event_type = 'UNKNOWN_EVENT'
        db.commit()
        for attempt in range(1, screening.MAX_ATTEMPTS + 1):
            assert screening.process_next(db) is True
            db.refresh(event)
            assert event.attempts == attempt
        assert event.processed_at is not None and 'Unknown event type' in event.last_error
        assert db.get(Transaction, tx_id).screening_status == 'FAILED'
        assert db.scalar(select(AuditEvent).where(AuditEvent.action == 'SCREENING_FAILED')) is not None
        assert screening.process_next(db) is False
        assert screening.screen(db, db.get(Transaction, tx_id)) is None


def test_missing_transaction_counts_as_failure(system):
    _, maker, _ = system
    with maker() as db:
        drain(db, limit=500)
        db.add(OutboxEvent(event_type='TRANSACTION_RECEIVED', aggregate_id='ghost', payload={}))
        db.commit()
        assert screening.process_next(db) is True
        assert 'Missing transaction' in db.scalar(select(OutboxEvent.last_error).where(OutboxEvent.aggregate_id == 'ghost'))


def test_screening_is_idempotent_for_already_screened_transactions(system):
    client, maker, headers = system
    payload = dict(external_id='IDEM-01', account_id='acct-personal-03', amount='14000.00', currency='GBP', direction='DEBIT',
                   counterparty='X Ltd', country='GB', occurred_at=datetime.now(timezone.utc).isoformat())
    tx_id = client.post('/api/transactions', json=payload, headers=headers).json()['id']
    with maker() as db:
        drain(db)
        tx = db.get(Transaction, tx_id)
        assert screening.screen(db, tx) is tx.alert


class StopWorker(Exception):
    pass


def test_worker_processes_batches_then_waits_on_redis_then_recovers(monkeypatch):
    calls = {'drain': [], 'sleep': 0, 'blpop': 0}

    class Session:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    outcomes = iter([3, RuntimeError('db down'), 0, 0])

    def fake_drain(db, limit):
        outcome = next(outcomes)
        calls['drain'].append(outcome)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    def fake_sleep(_):
        calls['sleep'] += 1
        if calls['sleep'] >= 3:
            raise StopWorker

    class FakeRedis:
        @classmethod
        def from_url(cls, *a, **k):
            return cls()

        def blpop(self, *a, **k):
            calls['blpop'] += 1
            if calls['blpop'] == 2:
                raise ConnectionError('redis down')

    import sys
    import types
    monkeypatch.setitem(sys.modules, 'redis', types.SimpleNamespace(Redis=FakeRedis))
    monkeypatch.setattr(worker, 'SessionLocal', Session)
    monkeypatch.setattr(worker, 'drain', fake_drain)
    monkeypatch.setattr(worker.time, 'sleep', fake_sleep)
    with pytest.raises(StopWorker):
        worker.run()
    assert calls['drain'][0] == 3 and isinstance(calls['drain'][1], RuntimeError)
    assert calls['blpop'] >= 1 and calls['sleep'] == 3


# ---- SSE streams -------------------------------------------------------------------------------------------

@pytest.fixture
def fast_sleep(monkeypatch):
    real = asyncio.sleep
    from app import register_api, watchlist_api

    async def quick(_):
        await real(0)
    monkeypatch.setattr(register_api.asyncio, 'sleep', quick)
    monkeypatch.setattr(watchlist_api.asyncio, 'sleep', quick)


def read_events(client, url, headers, stop_on, revoke=None, limit=60):
    events = []
    with client.stream('GET', url, headers=headers) as response:
        assert response.status_code == 200
        assert response.headers['content-type'].startswith('text/event-stream')
        for line in response.iter_lines():
            if line.startswith('event: '):
                events.append(line[7:])
                if events[-1] == 'heartbeat' and revoke:
                    revoke()
                    revoke = None
                if events[-1] == stop_on or len(events) >= limit:
                    break
    return events


def revoker(maker, headers):
    token = headers['Authorization'].split()[1]
    claims = jwt.decode(token, settings.jwt_secret, algorithms=['HS256'])

    def revoke():
        with maker() as db:
            db.add(RevokedToken(jti=claims['jti'], expires_at=datetime.now(timezone.utc) + timedelta(hours=1)))
            db.commit()
    return revoke


def test_investigation_stream_replays_events_and_ends_when_token_revoked(system, fast_sleep):
    client, maker, headers = system
    with maker() as db:
        drain(db, limit=500)
    events = read_events(client, '/api/investigations/stream?after=0', headers, 'unauthorised', revoke=revoker(maker, headers))
    assert events[0] == 'hello' and 'investigation' in events and events[-1] == 'unauthorised'


def test_watchlist_stream_heartbeats_and_ends_when_token_revoked(system, fast_sleep):
    client, maker, headers = system
    events = read_events(client, '/api/watchlist/stream', headers, 'unauthorised', revoke=revoker(maker, headers))
    assert events[0] == 'hello' and 'heartbeat' in events and events[-1] == 'unauthorised'


def test_streams_require_authentication(system):
    client, _, _ = system
    assert client.get('/api/watchlist/stream').status_code in (401, 403)
    assert client.get('/api/investigations/stream').status_code in (401, 403)
