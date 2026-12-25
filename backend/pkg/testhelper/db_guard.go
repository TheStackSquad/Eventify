// backend/pkg/testhelper/db_guard.go

package testhelper

import (
    "fmt"
    "net/url"
    "strings"
)

// requireTestDatabase refuses to hand a connection to the tests unless it points at a local database whose name ends in _test, in any
// letter case. The tests empty tables with TRUNCATE ... CASCADE, so one wrong POSTGRES_TEST_URI must never reach the dev data. The
// messages name the database but never repeat the address, which holds the password.
func requireTestDatabase(dsn string) error {
    u, err := url.Parse(strings.TrimSpace(dsn))
    if err != nil {
        return fmt.Errorf("the test database address is not readable")
    }
    if u.Scheme != "postgres" && u.Scheme != "postgresql" {
        return fmt.Errorf("the test database address is not a postgres:// address")
    }
    switch u.Hostname() {
    case "localhost", "127.0.0.1", "::1":
    default:
        return fmt.Errorf("the test database host %q is not local", u.Hostname())
    }
    name := strings.TrimPrefix(u.Path, "/")
    if !strings.HasSuffix(strings.ToLower(name), "_test") {
        return fmt.Errorf("the database %q is not a test database: its name must end in _test, because the tests empty tables", name)
    }
    return nil
}