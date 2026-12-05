"""End-to-end data flows: investigation timeline, rule windows, register filters, export failure and retention."""
import os
import time
from datetime import datetime, timedelta, timezone
from sqlalchemy import select
from app.config import settings
from app.models import Alert, ExportJob, RiskRule, Transaction, User, utcnow
from app.services import register
from app.services.rules import evaluate
from app.services.screening import drain


def setting(monkeypatch, name, value):
    monkeypatch.setattr(type(settings), '__setattr__', object.__setattr__)
    monkeypatch.setattr(settings, name, value)


def post_tx(client, headers, external_id, minutes=0, amount='14000.00', direction='DEBIT', account='acct-personal-03', country='GB'):
    payload = dict(external_id=external_id, account_id=account, amount=amount, currency='GBP', direction=direction,
                   counterparty='Timeline Ltd', country=country,
                   occurred_at=(datetime.now(timezone.utc) + timedelta(minutes=minutes)).isoformat())
    response = client.post('/api/transactions', json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()['id']


def test_investigation_timeline_follows_the_case_lifecycle(system):
    client, maker, headers = system
    tx_id = post_tx(client, headers, 'TIMELINE-01')
    with maker() as db:
        drain(db, limit=500)
        alert_id = db.scalar(select(Alert.id).where(Alert.transaction_id == tx_id))
    url = f'/api/alerts/{alert_id}'
    client.patch(url, json={'status': 'IN_REVIEW', 'assign_to_me': True, 'note': 'looking into it now'}, headers=headers)
    client.post(f'{url}/evidence-reviewed', json={'note': 'statements checked'}, headers=headers)
    client.patch(url, json={'status': 'ESCALATED'}, headers=headers)
    client.patch(url, json={'status': 'CLOSED', 'disposition': 'SUSPICIOUS', 'note': 'confirmed after review'}, headers=headers)
    body = client.get(f'{url}/investigation', headers=headers).json()
    kinds = [item['kind'] for item in body['timeline']]
    for expected in ('received', 'rules', 'alert', 'assigned', 'opened', 'note', 'evidence', 'escalated', 'closed'):
        assert expected in kinds, (expected, kinds)
    assert kinds.index('received') < kinds.index('alert') < kinds.index('closed')
    assert body['can_view_pii'] is True


def test_analyst_view_masks_personal_data(system):
    client, maker, headers = system
    with maker() as db:
        drain(db, limit=500)
        alert_id = db.scalar(select(Alert.id))
    login = client.post('/api/auth/login', json={'email': 'analyst@demo.local', 'password': 'ChangeMe123!'})
    analyst = {'Authorization': f"Bearer {login.json()['access_token']}"}
    body = client.get(f'/api/alerts/{alert_id}/investigation', headers=analyst).json()
    assert body['can_view_pii'] is False


def test_velocity_and_cumulative_windows_ignore_credits_and_other_accounts(system):
    client, maker, headers = system
    with maker() as db:
        drain(db, limit=500)
    for i in range(2):
        post_tx(client, headers, f'WIN-{i}', minutes=i, amount='170', account='acct-personal-03')
    other_account = post_tx(client, headers, 'WIN-OTHER', minutes=2, amount='170', account='acct-retail-01')
    credit = post_tx(client, headers, 'WIN-CREDIT', minutes=3, amount='170', direction='CREDIT')
    last = post_tx(client, headers, 'WIN-LAST', minutes=4, amount='170')
    with maker() as db:
        velocity = db.scalar(select(RiskRule).where(RiskRule.kind == 'VELOCITY'))
        cumulative = db.scalar(select(RiskRule).where(RiskRule.kind == 'CUMULATIVE_AMOUNT'))
        # Debits on this account within the window reach min_count; the credit and the other account's debit must not count.
        assert evaluate(db, db.get(Transaction, last), velocity) is not None
        assert evaluate(db, db.get(Transaction, credit), velocity) is None
        assert evaluate(db, db.get(Transaction, other_account), velocity) is None
        assert evaluate(db, db.get(Transaction, last), cumulative) is None


def test_cumulative_rule_triggers_when_total_reaches_threshold(system):
    client, maker, headers = system
    with maker() as db:
        drain(db, limit=500)
    post_tx(client, headers, 'CUM-1', minutes=1, amount='9000')
    last = post_tx(client, headers, 'CUM-2', minutes=2, amount='9000')
    with maker() as db:
        rule = db.scalar(select(RiskRule).where(RiskRule.kind == 'CUMULATIVE_AMOUNT'))
        assert 'totals 180' in evaluate(db, db.get(Transaction, last), rule)


def test_register_filters_by_analyst_location_and_dates(system):
    client, maker, headers = system
    with maker() as db:
        drain(db, limit=500)
        me = db.scalar(select(User.id).where(User.email == 'admin@demo.local'))
        alert = db.scalar(select(Alert))
    today = datetime.now(timezone.utc).date().isoformat()
    client.patch(f'/api/alerts/{alert.id}', json={'status': 'IN_REVIEW', 'assign_to_me': True}, headers=headers)
    mine = client.get(f'/api/investigations?analyst_id={me}&start_date={today}&end_date={today}&risk_min=0&risk_max=100', headers=headers).json()
    assert [row['id'] for row in mine['items']] == [alert.id]
    assert client.get('/api/investigations?city=Nowhere&county=Nowhere', headers=headers).json()['total'] == 0
    assert client.get('/api/investigations?q=100%25_x', headers=headers).json()['total'] == 0  # wildcard characters are escaped


def test_export_job_failure_is_recorded_and_leaves_no_file(system, monkeypatch, tmp_path):
    client, maker, headers = system
    with maker() as db:
        drain(db, limit=500)
    setting(monkeypatch, 'export_async_threshold', 1)
    setting(monkeypatch, 'export_dir', str(tmp_path / 'exports'))

    def explode(*args, **kwargs):
        raise RuntimeError('disk full')
    monkeypatch.setattr(register, 'render_chunk', explode)
    job = client.get('/api/investigations/export.csv?scope=all', headers=headers).json()
    for _ in range(100):
        status = client.get(job['status_url'], headers=headers).json()
        if status['status'] in ('READY', 'FAILED'):
            break
        time.sleep(0.05)
    assert status['status'] == 'FAILED' and status['error'] == 'RuntimeError'
    assert not list((tmp_path / 'exports').iterdir())
    assert client.get(status['job_id'] and f"/api/investigations/exports/{job['job_id']}/download", headers=headers).status_code == 409


def test_expired_download_link_is_gone(system, monkeypatch, tmp_path):
    client, maker, headers = system
    with maker() as db:
        drain(db, limit=500)
    setting(monkeypatch, 'export_async_threshold', 1)
    setting(monkeypatch, 'export_dir', str(tmp_path / 'exports'))
    job = client.get('/api/investigations/export.csv?scope=all', headers=headers).json()
    for _ in range(100):
        status = client.get(job['status_url'], headers=headers).json()
        if status['status'] == 'READY':
            break
        time.sleep(0.05)
    with maker() as db:
        db.get(ExportJob, job['job_id']).expires_at = utcnow() - timedelta(seconds=5)
        db.commit()
    assert client.get(f"/api/investigations/exports/{job['job_id']}/download", headers=headers).status_code == 410


def test_purge_removes_orphans_and_secure_delete_tolerates_missing_files(system, monkeypatch, tmp_path):
    _, maker, _ = system
    setting(monkeypatch, 'export_dir', str(tmp_path / 'exports'))
    setting(monkeypatch, 'export_ttl_seconds', 1)
    register.secure_delete(None)
    register.secure_delete(str(tmp_path / 'does-not-exist'))
    orphan = os.path.join(register.export_dir(), 'orphan.csv')
    with open(orphan, 'w') as fh:
        fh.write('secret')
    old = time.time() - 3600
    os.utime(orphan, (old, old))
    fresh = os.path.join(register.export_dir(), 'fresh.csv')
    with open(fresh, 'w') as fh:
        fh.write('keep')
    with maker() as db:
        register.purge_exports(db)
    assert not os.path.exists(orphan) and os.path.exists(fresh)
