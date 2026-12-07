// backend/pkg/handlers/auth/password_policy.go

package auth

import (
    "strings"
    "unicode/utf8"
)

// minPasswordChars is the shortest password accepted at sign-up and at reset (F424). The longest is maxPasswordBytes, the most bcrypt uses.
const minPasswordChars = 8

// Stable codes the frontend turns into messages. The message text next to each code is plain English that older clients understand too.
const (
    CodePasswordTooShort  = "PASSWORD_TOO_SHORT"
    CodePasswordTooLong   = "PASSWORD_TOO_LONG"
    CodePasswordTooCommon = "PASSWORD_TOO_COMMON"
)

// commonPasswords holds very common passwords of 8 or more characters, in lower case. A password is refused only when it equals one
// of them as a whole, ignoring letter case. Merely containing a common word is fine, so a long passphrase is never refused for a part of it.
var commonPasswords = func() map[string]struct{} {
    m := make(map[string]struct{})
    for _, p := range strings.Fields(`
password password1 password12 password123 password1234 password01 password! password@123 passw0rd p@ssw0rd p@ssword pa$$w0rd pass1234 pass@123 passpass
12345678 123456789 1234567890 12345678910 87654321 987654321 11111111 111111111 1111111111 00000000 000000000 0000000000 12341234 123123123 12121212 11223344
1q2w3e4r 1q2w3e4r5t 1qaz2wsx 1qazxsw2 zaq12wsx qwertyui qwertyuiop qwerty123 qwerty1234 qwerty12 qwerty@123 asdfghjk asdfghjkl asdf1234 zxcvbnm1 zxcvbnm123 qazwsxedc abcd1234 abc12345 abc@1234 abcdefgh abcdefg1
iloveyou iloveyou1 iloveyou2 letmein1 letmein123 welcome1 welcome12 welcome123 welcome@123
admin123 admin1234 admin@123 adminadmin administrator changeme changeme123 test1234 testtest testing123
football football1 baseball basketball superman batman123 trustno1 starwars princess princess1 sunshine sunshine1 monkey123 dragon123 master123 shadow123 michael1 jordan23 jennifer computer internet whatever freedom1 secret123 mypassword mypassword1
eventify eventify1 eventify123 bandhit1 bandhit12 bandhit123 nigeria1 nigeria123 lagos123 naija123
`) {
        m[p] = struct{}{}
    }
    return m
}()

// checkPassword applies the password rules shared by sign-up and password reset.
func checkPassword(pw string) (code, message string, ok bool) {
    if utf8.RuneCountInString(pw) < minPasswordChars {
        return CodePasswordTooShort, "Password too short", false
    }
    if len(pw) > maxPasswordBytes {
        return CodePasswordTooLong, "Password is too long (72 bytes at most).", false
    }
    if _, common := commonPasswords[strings.ToLower(pw)]; common {
        return CodePasswordTooCommon, "Password too common", false
    }
    return "", "", true
}
