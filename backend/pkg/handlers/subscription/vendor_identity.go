// backend/pkg/handlers/subscription/vendor_identity.go

package handlers

import (
    "errors"
    "net/http"

    "github.com/eventify/backend/pkg/middleware"
    "github.com/gin-gonic/gin"
)

// respondVendorIdentityError answers when the vendor id cannot be resolved for a request.
// A signed-in user who owns no vendor profile is refused with 403 (F423): they are authenticated, they just may not use
// a vendor-only action, and a 401 would make the frontend treat a valid session as expired. Everything else stays 401.
func respondVendorIdentityError(c *gin.Context, err error) {
    if errors.Is(err, middleware.ErrNotAVendor) {
        c.JSON(http.StatusForbidden, gin.H{
            "status":  "error",
            "code":    "VENDOR_PROFILE_REQUIRED",
            "message": "A vendor profile is required for this action.",
        })
        return
    }
    c.JSON(http.StatusUnauthorized, gin.H{"status": "error", "message": "Unauthorized"})
}
