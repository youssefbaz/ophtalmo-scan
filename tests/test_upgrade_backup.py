"""The database of the previous version is copied once before names are encrypted."""
import os
import sqlite3
import stat


def _backup_before_redesign(con, path):
    # Imported late: conftest must choose the test database before this module is loaded.
    from database.migrations import _backup_before_redesign as backup
    backup(con, path)


def _db(path, extra=""):
    con = sqlite3.connect(path)
    con.execute(f"CREATE TABLE users (id TEXT, nom TEXT{extra})")
    con.execute("INSERT INTO users (id, nom) VALUES ('1', 'Bernard')")
    con.commit()
    return con


def test_old_database_is_copied_once(app, tmp_path):
    path = str(tmp_path / "o.db")
    con, dest = _db(path), path + ".avant-refonte"
    _backup_before_redesign(con, path)
    assert stat.S_IMODE(os.stat(dest).st_mode) == 0o600
    con.execute("UPDATE users SET nom='chiffré'")
    con.commit()
    _backup_before_redesign(con, path)
    assert sqlite3.connect(dest).execute("SELECT nom FROM users").fetchone()[0] == "Bernard"
    assert sorted(os.listdir(tmp_path)) == ["o.db", "o.db.avant-refonte"]


def test_new_or_empty_database_is_not_copied(app, tmp_path):
    path = str(tmp_path / "n.db")
    _backup_before_redesign(_db(path, ", session_version INTEGER"), path)
    empty = str(tmp_path / "e.db")
    _backup_before_redesign(sqlite3.connect(empty), empty)
    assert not [f for f in os.listdir(tmp_path) if "avant" in f]
