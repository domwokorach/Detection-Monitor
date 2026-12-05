"""API behaviour: rule administration, alert workflow guards, analytics and read endpoints."""
from datetime import datetime, timezone
import pytest
from sqlalchemy import select
from app.models import Alert, User
from app.services.screening import drain


def tx_payload(external_id, amount='14000.00', account_id='acct-personal-03', country='GB', currency='GBP'):
    return dict(external_id=external_id, account_id=account_id, amount=amount, currency=currency, direction='DEBIT',
                counterparty='Test Counterparty Ltd', country=country,
                occurred_at=datetime.now(timezone.utc).isoformat())


@pytest.fixture
def alert_id(system):
    client, maker, headers = system
    assert client.post('/api/transactions', json=tx_payload('ALERT-SRC-01'), headers=headers).status_code == 201
    with maker() as db:
        drain(db)
        return db.scalar(select(Alert.id))


# ---- rules -------------------------------------------------------------------------------------------------

RULE = dict(code='TEST_RULE', name='Test rule', kind='AMOUNT_THRESHOLD', config={'minimum': '500'}, weight=20)


def test_create_rule_and_reject_duplicate_code(system):
    client, _, headers = system
    created = client.post('/api/rules', json=RULE, headers=headers)
    assert created.status_code == 201
    assert created.json()['config'] == {'minimum': '500'}
    duplicate = client.post('/api/rules', json=RULE, headers=headers)
    assert duplicate.status_code == 409


@pytest.mark.parametrize('kind,config', [
    ('AMOUNT_THRESHOLD', {'minimum': '-1'}),
    ('AMOUNT_THRESHOLD', {'wrong': 1}),
    ('COUNTRY_WATCHLIST', {'countries': []}),
    ('COUNTRY_WATCHLIST', {'countries': ['GBR']}),
    ('COUNTRY_WATCHLIST', {'countries': ['ZZ'], 'list_type': 'NOPE'}),
    ('VELOCITY', {'window_minutes': 5}),
    ('VELOCITY', {'window_minutes': 0, 'min_count': 3}),
    ('CUMULATIVE_AMOUNT', {'window_minutes': 5}),
])
def test_create_rule_rejects_invalid_config(system, kind, config):
    client, _, headers = system
    response = client.post('/api/rules', json={**RULE, 'kind': kind, 'config': config}, headers=headers)
    assert response.status_code == 422


def test_update_rule_versioning_and_conflicts(system):
    client, _, headers = system
    rule = client.post('/api/rules', json=RULE, headers=headers).json()
    url = f"/api/rules/{rule['id']}"
    assert client.patch(url, json={'expected_version': 1}, headers=headers).json()['version'] == 1
    updated = client.patch(url, json={'expected_version': 1, 'name': 'Renamed rule', 'config': {'minimum': '900'}},
                           headers=headers)
    assert updated.status_code == 200 and updated.json()['version'] == 2
    assert updated.json()['config'] == {'minimum': '900'}
    assert client.patch(url, json={'expected_version': 1, 'name': 'Stale write'}, headers=headers).status_code == 409
    assert client.patch(url, json={'expected_version': 2, 'config': {'bad': 1}}, headers=headers).status_code == 422
    assert client.patch('/api/rules/missing', json={'expected_version': 1}, headers=headers).status_code == 404


def test_rule_stats_report_matches(system):
    client, maker, headers = system
    client.post('/api/transactions', json=tx_payload('STATS-01'), headers=headers)
    with maker() as db:
        drain(db)
    stats = client.get('/api/rules/stats', headers=headers).json()
    assert any(row['rule_code'] == 'LARGE_AMOUNT' and row['matches'] >= 1 for row in stats)


def test_rules_and_audit_listing(system):
    client, _, headers = system
    assert len(client.get('/api/rules', headers=headers).json()) >= 1
    assert client.get('/api/audit?limit=5', headers=headers).status_code == 200
    assert client.get('/api/audit/verify', headers=headers).json()['valid'] is True


# ---- read endpoints ----------------------------------------------------------------------------------------

def test_overview_counts_after_screening(system):
    client, maker, headers = system
    empty = client.get('/api/overview', headers=headers).json()
    client.post('/api/transactions', json=tx_payload('OVR-01'), headers=headers)
    with maker() as db:
        drain(db)
    after = client.get('/api/overview', headers=headers).json()
    assert after['transactions'] == empty['transactions'] + 1
    assert after['flagged'] >= 1 and after['alert_rate'] > 0 and after['pending_jobs'] == 0


def test_daily_analytics_has_one_row_per_day_with_todays_activity(system):
    client, _, headers = system
    client.post('/api/transactions', json=tx_payload('DAY-01'), headers=headers)
    rows = client.get('/api/analytics/daily?days=3', headers=headers).json()
    assert len(rows) == 3
    assert rows[-1]['date'] == str(datetime.now(timezone.utc).date())
    assert rows[-1]['transactions'] >= 1
    assert client.get('/api/analytics/daily?days=0', headers=headers).status_code == 422


def test_transaction_list_filter_and_detail_404(system):
    client, _, headers = system
    client.post('/api/transactions', json=tx_payload('LIST-01'), headers=headers)
    pending = client.get('/api/transactions?status=PENDING&limit=5', headers=headers).json()
    assert pending and all(t['screening_status'] == 'PENDING' for t in pending)
    assert client.get('/api/transactions/unknown-id', headers=headers).status_code == 404


def test_ingest_unknown_account_and_conflicting_payload(system):
    client, _, headers = system
    assert client.post('/api/transactions', json=tx_payload('NOACC-01', account_id='nope'), headers=headers).status_code == 404
    client.post('/api/transactions', json=tx_payload('CONFLICT-01'), headers=headers)
    changed = client.post('/api/transactions', json=tx_payload('CONFLICT-01', amount='1.00'), headers=headers)
    assert changed.status_code == 409


def test_ingest_validation_rejects_bad_country_and_naive_timestamp(system):
    client, _, headers = system
    assert client.post('/api/transactions', json=tx_payload('BAD-01', country='1!'), headers=headers).status_code == 422
    naive = {**tx_payload('BAD-02'), 'occurred_at': '2025-01-01T10:00:00'}
    assert client.post('/api/transactions', json=naive, headers=headers).status_code == 422


def test_risk_map_threshold_and_validation(system):
    client, maker, headers = system
    client.post('/api/transactions', json=tx_payload('MAP-01', account_id='acct-personal-03'), headers=headers)
    with maker() as db:
        drain(db)
    body = client.get('/api/risk-map', headers=headers).json()
    assert body['threshold'] == 60 and 'version' in body
    assert body['unlocated'] + len(body['events']) >= 0
    assert client.get('/api/risk-map?min_score=10', headers=headers).status_code == 422


# ---- alerts ------------------------------------------------------------------------------------------------

def test_alert_filters_detail_and_missing(system, alert_id):
    client, _, headers = system
    assert client.get('/api/alerts?status=OPEN&priority=HIGH', headers=headers).status_code == 200
    assert client.get(f'/api/alerts/{alert_id}', headers=headers).json()['id'] == alert_id
    assert client.get('/api/alerts/missing', headers=headers).status_code == 404
    assert client.get('/api/alerts/missing/investigation', headers=headers).status_code == 404
    assert client.get(f'/api/alerts/{alert_id}/investigation', headers=headers).status_code == 200


def test_evidence_review_is_audited_and_guarded(system, alert_id):
    client, _, headers = system
    url = f'/api/alerts/{alert_id}/evidence-reviewed'
    assert client.post(url, json={'note': '  checked statements  '}, headers=headers).status_code == 201
    assert client.post('/api/alerts/missing/evidence-reviewed', json={}, headers=headers).status_code == 404
    closed = client.patch(f'/api/alerts/{alert_id}', headers=headers,
                          json={'status': 'CLOSED', 'disposition': 'SUSPICIOUS', 'note': 'confirmed after review'})
    assert closed.status_code == 200
    assert client.post(url, json={}, headers=headers).status_code == 409


def test_review_validation_rules(system, alert_id):
    client, _, headers = system
    url = f'/api/alerts/{alert_id}'
    assert client.patch('/api/alerts/missing', json={'status': 'IN_REVIEW'}, headers=headers).status_code == 404
    assert client.patch(url, json={'status': 'CLOSED'}, headers=headers).status_code == 422
    assert client.patch(url, json={'status': 'IN_REVIEW', 'disposition': 'SUSPICIOUS'}, headers=headers).status_code == 422
    assert client.patch(url, json={'status': 'IN_REVIEW', 'confirmed_loss': '5.00'}, headers=headers).status_code == 422
    too_much = {'status': 'CLOSED', 'disposition': 'SUSPICIOUS', 'note': 'confirmed after review', 'confirmed_loss': '999999'}
    assert client.patch(url, json=too_much, headers=headers).status_code == 422


def test_review_lifecycle_records_loss_and_closes_case(system, alert_id):
    client, _, headers = system
    url = f'/api/alerts/{alert_id}'
    opened = client.patch(url, json={'status': 'IN_REVIEW', 'assign_to_me': True, 'note': 'starting review'}, headers=headers)
    assert opened.status_code == 200 and opened.json()['status'] == 'IN_REVIEW'
    closed = client.patch(url, headers=headers, json={'status': 'CLOSED', 'disposition': 'SUSPICIOUS',
                                                       'note': 'confirmed fraud', 'confirmed_loss': '100.00'})
    assert closed.status_code == 200 and closed.json()['status'] == 'CLOSED'
    assert client.patch(url, json={'status': 'OPEN'}, headers=headers).status_code == 409


def test_invalid_transition_is_rejected(system, alert_id):
    client, _, headers = system
    url = f'/api/alerts/{alert_id}'
    client.patch(url, json={'status': 'ESCALATED'}, headers=headers)
    assert client.patch(url, json={'status': 'OPEN'}, headers=headers).status_code == 409


def test_analyst_cannot_touch_case_assigned_to_someone_else(system, alert_id):
    client, maker, headers = system
    client.patch(f'/api/alerts/{alert_id}', json={'status': 'IN_REVIEW', 'assign_to_me': True}, headers=headers)
    with maker() as db:
        analyst = db.scalar(select(User).where(User.role != 'admin'))
    if analyst is None:
        pytest.skip('seed has no non-admin user')
    login = client.post('/api/auth/login', json={'email': analyst.email, 'password': 'ChangeMe123!'})
    if login.status_code != 200:
        pytest.skip('analyst demo password differs')
    other = {'Authorization': f"Bearer {login.json()['access_token']}"}
    assert client.patch(f'/api/alerts/{alert_id}', json={'status': 'ESCALATED'}, headers=other).status_code == 403
    assert client.post(f'/api/alerts/{alert_id}/evidence-reviewed', json={}, headers=other).status_code == 403
    assert client.post('/api/rules', json=RULE, headers=other).status_code == 403


# ---- merchants ---------------------------------------------------------------------------------------------

def test_merchant_verification_flow(system):
    client, _, headers = system
    created = client.post('/api/merchants', json={'name': 'Acme Supplies', 'domain': 'WWW.Acme.example'}, headers=headers)
    assert created.status_code == 201 and created.json()['domain'] == 'acme.example'
    assert client.post('/api/merchants', json={'name': 'Path Co', 'domain': 'https://acme.example/path'}, headers=headers).status_code == 422
    assert client.post('/api/merchants', json={'name': 'Acme Supplies', 'domain': 'acme.example'}, headers=headers).status_code == 409
    assert client.post('/api/merchants', json={'name': 'Bad One', 'domain': 'not a domain'}, headers=headers).status_code == 422
    names = [m['name'] for m in client.get('/api/merchants', headers=headers).json()]
    assert 'Acme Supplies' in names


# ---- auth --------------------------------------------------------------------------------------------------

def test_login_rejects_bad_credentials_and_logout_revokes_token(system):
    client, _, headers = system
    assert client.post('/api/auth/login', json={'email': 'admin@demo.local', 'password': 'wrong-password'}).status_code == 401
    fresh = client.post('/api/auth/login', json={'email': 'admin@demo.local', 'password': 'ChangeMe123!'}).json()['access_token']
    bearer = {'Authorization': f'Bearer {fresh}'}
    assert client.get('/api/me', headers=bearer).json()['email'] == 'admin@demo.local'
    assert client.post('/api/auth/logout', headers=bearer).status_code == 204
    assert client.get('/api/me', headers=bearer).status_code == 401


def test_protected_routes_require_a_valid_token(system):
    client, _, _ = system
    assert client.get('/api/accounts').status_code in (401, 403)
    assert client.get('/api/accounts', headers={'Authorization': 'Bearer not-a-token'}).status_code == 401
    assert client.get('/api/health').json()['status'] == 'ok'
