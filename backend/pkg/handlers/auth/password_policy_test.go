// backend/pkg/handlers/auth/password_policy_test.go

package auth

import (
    "strings"
    "testing"
    "unicode/utf8"
)

func TestCheckPassword(t *testing.T) {
    cases := []struct {
        name     string
        password string
        wantCode string
    }{
        {"empty", "", CodePasswordTooShort},
        {"seven characters", "Ab1!xyz", CodePasswordTooShort},
        {"eight characters", "Ab1!xyzq", ""},
        {"symbols are welcome", ".$AuditPwordHard123", ""},
        {"a passphrase that contains a common word", "my-password-is-a-long-phrase", ""},
        {"exactly 72 bytes", "Aa1!" + strings.Repeat("x", 68), ""},
        {"73 bytes", "Aa1!" + strings.Repeat("x", 69), CodePasswordTooLong},
        {"six accented characters are still too short", strings.Repeat("\u00e9", 6), CodePasswordTooShort},
        {"eight accented characters", strings.Repeat("\u00e9", 8), ""},
        {"37 accented characters are 74 bytes", strings.Repeat("\u00e9", 37), CodePasswordTooLong},
        {"common, lower case", "password123", CodePasswordTooCommon},
        {"common, mixed case", "PassWord123", CodePasswordTooCommon},
        {"common, digits only", "12345678", CodePasswordTooCommon},
        {"common, keyboard row", "QWERTYUIOP", CodePasswordTooCommon},
    }
    for _, tc := range cases {
        t.Run(tc.name, func(t *testing.T) {
            code, msg, ok := checkPassword(tc.password)
            if (tc.wantCode == "") != ok {
                t.Fatalf("ok = %v, want %v (code %q)", ok, tc.wantCode == "", code)
            }
            if code != tc.wantCode {
                t.Fatalf("code = %q, want %q", code, tc.wantCode)
            }
            if !ok && msg == "" {
                t.Fatal("a refusal must carry a message")
            }
        })
    }
}

func TestCommonPasswordListIsClean(t *testing.T) {
    if len(commonPasswords) < 80 {
        t.Fatalf("the list has only %d entries: was it cut short?", len(commonPasswords))
    }
    for p := range commonPasswords {
        if p != strings.ToLower(p) {
            t.Errorf("%q must be lower case", p)
        }
        if utf8.RuneCountInString(p) < minPasswordChars {
            t.Errorf("%q is shorter than the minimum, so listing it is pointless", p)
        }
    }
}
