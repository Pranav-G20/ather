"""Imported dataset rows are not protected by retention; the importer must say so."""
import logging
from datetime import datetime, timedelta

from src.models.metrics import ResourceMetric
from src.services.retention import purge_old_telemetry
from src.services.simulation import generate_simulation_data


def write_csv(tmp_path, timestamps):
    csv_dir = tmp_path / "data" / "csv"
    csv_dir.mkdir(parents=True)
    lines = ["timestamp,resource_type,region,utilization_percentage,cost_per_unit"]
    lines += [f"{ts.isoformat()},energy,Section-A,55.0,0.4" for ts in timestamps]
    (csv_dir / "telemetry.csv").write_text("\n".join(lines) + "\n")


def imported_rows(db):
    return db.query(ResourceMetric).filter(
        ResourceMetric.resource_type == "energy", ResourceMetric.region == "Section-A",
        ResourceMetric.utilization_percentage == 55.0)


def test_importing_old_rows_logs_a_retention_warning(db, tmp_path, monkeypatch, caplog):
    monkeypatch.chdir(tmp_path)
    now = datetime.utcnow()
    write_csv(tmp_path, [now - timedelta(days=30), now - timedelta(days=20), now - timedelta(hours=1)])

    with caplog.at_level(logging.WARNING, logger="simulation"):
        generate_simulation_data(db, days=1)

    assert imported_rows(db).count() == 3
    warnings = [r.getMessage() for r in caplog.records if "retention purge" in r.getMessage()]
    assert len(warnings) == 1
    assert "2 of 3 imported dataset rows" in warnings[0]
    assert "RETENTION_HOURS=168" in warnings[0]


def test_no_warning_when_imported_rows_are_inside_the_window(db, tmp_path, monkeypatch, caplog):
    monkeypatch.chdir(tmp_path)
    write_csv(tmp_path, [datetime.utcnow() - timedelta(hours=2)])
    with caplog.at_level(logging.WARNING, logger="simulation"):
        generate_simulation_data(db, days=1)
    assert not [r for r in caplog.records if "retention purge" in r.getMessage()]


def test_the_warning_is_truthful_old_imported_rows_really_are_purged(db, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    now = datetime.utcnow()
    write_csv(tmp_path, [now - timedelta(days=30), now - timedelta(hours=1)])
    generate_simulation_data(db, days=1)
    assert imported_rows(db).count() == 2

    purge_old_telemetry(db, retention_hours=168)
    assert imported_rows(db).count() == 1  # the 30-day-old import is gone


def test_a_larger_retention_window_keeps_imported_history(db, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    write_csv(tmp_path, [datetime.utcnow() - timedelta(days=30)])
    generate_simulation_data(db, days=1)
    purge_old_telemetry(db, retention_hours=24 * 60)
    assert imported_rows(db).count() == 1
