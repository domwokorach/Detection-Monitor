"""Tamper evidence, input validation, fail-open infrastructure paths and schema upgrade helper."""
import sys
import types
from datetime import datetime, timedelta, timezone
import jwt
import pytest
from sqlalchemy import create_engine, inspect, select, text
from sqlalchemy.orm import sessionmaker
from app import api, db as db_module, main, security
from app.config import settings
from app.models import Alert, AuditEvent, AuditHead, RevokedToken, RiskRule, Transaction, User
from app.seed import seed_demo
from app.services import brand_search, investigation, register
from app.services.audit import append_audit, verify_chain
from app.services.screening import drain


# ---- audit chain -------------------------------------------------------------------------------------------

def test_chain_detects_edited_entry_and_replaced_head(system):
    client, maker, headers = system
    with maker() as db:
        drain(db, limit=500)
        assert verify_chain(db)['valid']
        victim = db.scalars(select(AuditEvent).order_by(AuditEvent.seq)).first()
        victim.after = {'tampered': True}
        db.commit()
        broken = verify_chain(db)
        assert broken['valid'] is False and broken['broken_at_seq'] == victim.seq
    assert client.get('/api/audit/verify', headers=headers).json()['valid'] is False


def test_chain_detects_truncated_tail(system):
    _, maker, _ = system
    with maker() as db:
        drain(db, limit=500)
        db.get(AuditHead, 1).last_hash = 'f' * 64
        db.commit()
        assert verify_chain(db) == {'valid': False, 'checked': db.query(AuditEvent).count(), 'broken_at_seq': 'HEAD'}


def test_audit_head_is_created_on_first_write(tmp_path):
    from app.db import Base, make_engine
    engine = make_engine(f"sqlite:///{tmp_path / 'fresh.db'}")
    Base.metadata.create_all(engine)
    with sessionmaker(bind=engine)() as db:
        append_audit(db, actor='tester', action='X', entity_type='t', entity_id='1')
        db.commit()
        assert verify_chain(db)['valid']
    engine.dispose()


# ---- security ----------------------------------------------------------------------------------------------

def test_revoke_token_ignores_garbage_is_idempotent_and_prunes_expired(system):
    _, maker, _ = system
    now = datetime.now(timezone.utc)
    token = jwt.encode({'sub': 'u', 'jti': 'jti-1', 'exp': now + timedelta(hours=1)}, settings.jwt_secret, algorithm='HS256')
    with maker() as db:
        db.add(RevokedToken(jti='old', expires_at=now - timedelta(days=1)))
        db.commit()
        security.revoke_token(db, 'not-a-jwt')
        security.revoke_token(db, token)
        security.revoke_token(db, token)
        db.commit()
        jtis = {r.jti for r in db.scalars(select(RevokedToken))}
        assert jtis == {'jti-1'}
        assert security.verify_token(db, token) is None


def test_verify_token_rejects_unknown_subject_and_wrong_secret(system):
    _, maker, _ = system
    unknown = jwt.encode({'sub': 'nobody', 'exp': datetime.now(timezone.utc) + timedelta(hours=1)}, settings.jwt_secret, algorithm='HS256')
    forged = jwt.encode({'sub': 'nobody', 'exp': datetime.now(timezone.utc) + timedelta(hours=1)}, 'x' * 40, algorithm='HS256')
    no_sub = jwt.encode({'exp': datetime.now(timezone.utc) + timedelta(hours=1)}, settings.jwt_secret, algorithm='HS256')
    with maker() as db:
        assert security.verify_token(db, unknown) is None
        assert security.verify_token(db, forged) is None
        assert security.verify_token(db, no_sub) is None


# ---- investigations register validation -------------------------------------------------------------------

@pytest.mark.parametrize('query', [
    'status=NOPE', 'severity=NOPE', 'start_date=2025-02-01&end_date=2025-01-01', 'risk_min=80&risk_max=20',
    'sort=bogus', 'risk_min=101', 'page=0', 'page_size=101',
])
def test_register_rejects_invalid_parameters(system, query):
    client, _, headers = system
    assert client.get(f'/api/investigations?{query}', headers=headers).status_code == 422


def test_register_accepts_comma_separated_filters_and_reports_masking(system):
    client, maker, headers = system
    with maker() as db:
        drain(db, limit=500)
    body = client.get('/api/investigations?status=OPEN,IN_REVIEW&severity=high&q=ltd&sort=risk&direction=asc', headers=headers).json()
    assert 'items' in body and body['pii_masked'] is False
    assert client.get('/api/investigations/summary', headers=headers).status_code == 200


def test_too_many_ids_and_missing_ids_are_rejected(system):
    client, _, headers = system
    many = '&'.join(f'ids=id{i}' for i in range(register.MAX_IDS + 1))
    assert client.get(f'/api/investigations/export.csv?scope=selected&{many}', headers=headers).status_code == 422
    assert client.get('/api/investigations/export.csv?scope=page', headers=headers).status_code == 422


def test_export_jobs_are_private_and_state_is_enforced(system):
    client, maker, headers = system
    assert client.get('/api/investigations/exports/missing', headers=headers).status_code == 404
    assert client.get('/api/investigations/exports/missing/download', headers=headers).status_code == 404
    with maker() as db:
        user = db.scalar(select(User).where(User.email == 'admin@demo.local'))
        job = register.ExportJob(user_id=user.id, status='QUEUED', scope='all', filters={}, total=1)
        db.add(job)
        db.commit()
        job_id = job.id
    status = client.get(f'/api/investigations/exports/{job_id}', headers=headers).json()
    assert status['status'] == 'QUEUED' and status['download_url'] is None
    assert client.get(f'/api/investigations/exports/{job_id}/download', headers=headers).status_code == 409


@pytest.mark.parametrize('action,after,before,expected', [
    ('ALERT_CREATED', {}, {}, 'created'),
    ('TRANSACTION_SCREENED', {}, {}, None),
    ('ALERT_REVIEWED', {'status': 'ESCALATED'}, {'status': 'OPEN'}, 'escalated'),
    ('ALERT_REVIEWED', {'status': 'CLOSED'}, {'status': 'OPEN'}, 'closed'),
    ('ALERT_REVIEWED', {'status': 'IN_REVIEW'}, {'status': 'OPEN'}, 'opened'),
    ('ALERT_REVIEWED', {'status': 'OPEN'}, {'status': 'CLOSED'}, 'updated'),
    ('ALERT_REVIEWED', {'status': 'OPEN', 'assigned_to': 'a'}, {'status': 'OPEN'}, 'assigned'),
    ('ALERT_REVIEWED', {'status': 'OPEN', 'review_note': 'n'}, {'status': 'OPEN'}, 'note'),
    ('ALERT_REVIEWED', {'status': 'OPEN'}, {'status': 'OPEN'}, 'updated'),
])
def test_classify_maps_audit_entries_to_investigation_changes(action, after, before, expected):
    assert register.classify(AuditEvent(action=action, after=after, before=before)) == expected


# ---- investigation masking ---------------------------------------------------------------------------------

def test_address_masking_hides_detail_but_keeps_area():
    assert investigation.mask_address(None) is None
    masked = investigation.mask_address({'line1': '10 Downing Street', 'line2': None, 'postcode': 'SW1A 2AA', 'city': 'London'})
    assert masked['line1'].startswith('1') and 'Downing' not in masked['line1']
    assert masked['line2'] is None and masked['postcode'] == 'SW1A •••' and masked['city'] == 'London'
    assert investigation.mask_address({'line1': 'x'})['postcode'] is None
    assert investigation._address(None, True) is None
    assert investigation._address({'line1': 'abc'}, True) == {'line1': 'abc'}


def test_investigation_reports_high_value_unavailable_without_threshold_rule(system):
    client, maker, headers = system
    with maker() as db:
        drain(db, limit=500)
        alert_id = db.scalar(select(Alert.id).order_by(Alert.risk_score.desc()))
        for rule in db.scalars(select(RiskRule).where(RiskRule.kind == 'AMOUNT_THRESHOLD')):
            rule.enabled = False
        db.commit()
    body = client.get(f'/api/alerts/{alert_id}/investigation', headers=headers).json()
    high_value = next(f for f in body['factors'] if f['code'] == 'HIGH_VALUE')
    assert high_value['status'] == 'unavailable'


# ---- infrastructure fail-open paths -----------------------------------------------------------------------

def install_fake_redis(monkeypatch, client):
    class FakeRedis:
        @classmethod
        def from_url(cls, *a, **k):
            return client
    monkeypatch.setitem(sys.modules, 'redis', types.SimpleNamespace(Redis=FakeRedis))


def enable_redis(monkeypatch):
    monkeypatch.setattr(type(settings), '__setattr__', object.__setattr__)
    monkeypatch.setattr(settings, 'notify_redis', True)


def test_notify_screening_pushes_wakeup_and_survives_redis_failure(monkeypatch):
    sent = []

    class Good:
        def lpush(self, key, value):
            sent.append((key, value))

        def close(self):
            sent.append('closed')

    class Broken:
        def lpush(self, *a):
            raise ConnectionError('down')
    enable_redis(monkeypatch)
    install_fake_redis(monkeypatch, Good())
    api.notify_screening()
    assert sent == [('fraud:screening:wakeup', 'new-event'), 'closed']
    install_fake_redis(monkeypatch, Broken())
    api.notify_screening()  # must not raise


def test_notify_screening_is_a_noop_when_redis_is_disabled(monkeypatch):
    monkeypatch.setattr(type(settings), '__setattr__', object.__setattr__)
    monkeypatch.setattr(settings, 'notify_redis', False)
    api.notify_screening()


def test_redis_cache_degrades_to_uncached_on_errors(monkeypatch):
    store = {}

    class Client:
        def get(self, key):
            return store.get(key)

        def set(self, key, value, ex):
            store[key] = value.encode()

        def ttl(self, key):
            return 42
    install_fake_redis(monkeypatch, Client())
    cache = brand_search.RedisCache('redis://x')
    cache.set('k', 'v', 10)
    assert cache.get('k') == 'v' and cache.get('missing') is None and cache.ttl('k') == 42

    class Down:
        def get(self, key):
            raise ConnectionError

        def set(self, *a, **k):
            raise ConnectionError

        def ttl(self, key):
            raise ConnectionError
    install_fake_redis(monkeypatch, Down())
    broken = brand_search.RedisCache('redis://x')
    broken.set('k', 'v', 10)
    assert broken.get('k') is None and broken.ttl('k') == 0


def test_brand_search_factory_is_cached_and_cache_optional(monkeypatch):
    monkeypatch.setattr(brand_search, '_service', None)
    monkeypatch.setattr(type(settings), '__setattr__', object.__setattr__)
    monkeypatch.setattr(settings, 'notify_redis', False)
    first = brand_search.get_brand_search()
    assert brand_search.get_brand_search() is first


def test_get_db_yields_and_closes_a_session():
    gen = db_module.get_db()
    session = next(gen)
    assert session.execute(text('select 1')).scalar() == 1
    with pytest.raises(StopIteration):
        next(gen)


def test_schema_upgrade_adds_missing_columns_once(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'old.db'}")
    with engine.begin() as conn:
        conn.execute(text('CREATE TABLE accounts (id VARCHAR(36) PRIMARY KEY)'))
        conn.execute(text('CREATE TABLE merchants (id VARCHAR(36) PRIMARY KEY)'))
    monkeypatch.setattr(main, 'engine', engine)
    main.ensure_account_la_code()
    main.ensure_account_la_code()  # idempotent
    assert {c['name'] for c in inspect(engine).get_columns('accounts')} == {'id', 'la_code', 'address'}
    assert 'address' in {c['name'] for c in inspect(engine).get_columns('merchants')}
    engine.dispose()


def test_lifespan_bootstraps_schema_and_optionally_seeds(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    engine = db_module.make_engine(f"sqlite:///{tmp_path / 'boot.db'}")
    maker = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    monkeypatch.setattr(main, 'engine', engine)
    monkeypatch.setattr(main, 'SessionLocal', maker)
    monkeypatch.setenv('SEED_DEMO', '1')
    with TestClient(main.app) as client:
        assert client.get('/api/health').json()['status'] == 'ok'
    with maker() as db:
        assert db.scalar(select(Transaction.id)) is not None
        seed_demo(db)  # idempotent: seeding twice must not duplicate or fail
    engine.dispose()
