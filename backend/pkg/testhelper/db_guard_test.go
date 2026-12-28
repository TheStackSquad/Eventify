// backend/pkg/testhelper/db_guard_test.go

package testhelper

import (
    "strings"
    "testing"
)

func TestRequireTestDatabase_AcceptsLocalTestDatabases(t *testing.T) {
    for _, dsn := range []string{
        "postgres://u:p@localhost:5432/Eventify_test?sslmode=disable",
        "postgres://u:p@127.0.0.1:5433/eventify_test",
        "postgresql://u@[::1]:5432/My_TEST?sslmode=disable",
        "postgres://u:p%40x@localhost/Eventify_test",
    } {
        if err := requireTestDatabase(dsn); err != nil {
            t.Errorf("%s must be accepted: %v", dsn, err)
        }
    }
}

func TestRequireTestDatabase_RefusesEverythingElse(t *testing.T) {
    cases := []struct{ name, dsn, mention string }{
        {"the dev database", "postgres://u:p@localhost:5432/Eventify?sslmode=disable", "Eventify"},
        {"the rig database", "postgres://u:p@localhost:55532/eventify_loadtest", "eventify_loadtest"},
        {"the maintenance database", "postgres://u:p@localhost:5432/postgres", "not a test database"},
        {"no database name", "postgres://u:p@localhost:5432/", "not a test database"},
        {"a remote server", "postgres://u:p@db.example.com:5432/Eventify_test", "not local"},
        {"nonsense", "::not a url::", "not readable"},
        {"key value style", "host=localhost dbname=Eventify", "not a postgres"},
        {"empty", "", "not a postgres"},
    }
    for _, c := range cases {
        err := requireTestDatabase(c.dsn)
        if err == nil {
            t.Errorf("%s: must be refused", c.name)
            continue
        }
        if !strings.Contains(err.Error(), c.mention) {
            t.Errorf("%s: the message %q should mention %q", c.name, err.Error(), c.mention)
        }
        if strings.Contains(err.Error(), ":p@") || strings.Contains(err.Error(), "u:p") {
            t.Errorf("%s: the message must never repeat the password: %q", c.name, err.Error())
        }
    }
}