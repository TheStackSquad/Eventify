// backend/pkg/handlers/subscription/vendor_identity_test.go

package handlers

import (
    "errors"
    "fmt"
    "net/http"
    "net/http/httptest"
    "testing"

    "github.com/eventify/backend/pkg/middleware"
    "github.com/gin-gonic/gin"
    "github.com/stretchr/testify/assert"
)

func vendorIdentityReply(err error) *httptest.ResponseRecorder {
    gin.SetMode(gin.TestMode)
    w := httptest.NewRecorder()
    c, _ := gin.CreateTestContext(w)
    c.Request = httptest.NewRequest("GET", "/", nil)
    respondVendorIdentityError(c, err)
    return w
}

func TestRespondVendorIdentityError(t *testing.T) {
    assert.Equal(t, http.StatusForbidden, vendorIdentityReply(middleware.ErrNotAVendor).Code)
    assert.Equal(t, http.StatusForbidden, vendorIdentityReply(fmt.Errorf("lookup: %w", middleware.ErrNotAVendor)).Code)
    assert.Contains(t, vendorIdentityReply(middleware.ErrNotAVendor).Body.String(), "VENDOR_PROFILE_REQUIRED")
    assert.Equal(t, http.StatusUnauthorized, vendorIdentityReply(errors.New("authentication required")).Code)
}
