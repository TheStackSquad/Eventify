// backend/pkg/middleware/context_helpers_notvendor_test.go
//
// F423: the vendor repository reports "this user owns no vendor profile" as (nil, nil). Dereferencing that result
// panicked, which gin turned into a 500. A signed-in user without a vendor profile must get ErrNotAVendor instead.

package middleware

import (
    "context"
    "database/sql"
    "errors"
    "fmt"
    "testing"

    "github.com/eventify/backend/pkg/models"
    "github.com/google/uuid"
    "github.com/stretchr/testify/assert"
    "github.com/stretchr/testify/require"
)

func TestExtractVendorID_NoVendorProfile_NilNil(t *testing.T) {
    repo := &mockVendorRepository{
        getByOwnerIDFn: func(_ context.Context, _ uuid.UUID) (*models.Vendor, error) { return nil, nil },
    }
    c := newGinContext()
    c.Set("user_id", testUserID)

    var id uuid.UUID
    var err error
    require.NotPanics(t, func() { id, err = ExtractVendorID(c, repo) })

    assert.Equal(t, uuid.Nil, id)
    assert.ErrorIs(t, err, ErrNotAVendor)
    _, cached := c.Get("vendor_id")
    assert.False(t, cached, "nothing may be cached when the user owns no vendor profile")
}

func TestExtractVendorID_NoVendorProfile_NoRows(t *testing.T) {
    repo := &mockVendorRepository{
        getByOwnerIDFn: func(_ context.Context, _ uuid.UUID) (*models.Vendor, error) {
            return nil, fmt.Errorf("lookup: %w", sql.ErrNoRows)
        },
    }
    c := newGinContext()
    c.Set("user_id", testUserID)

    id, err := ExtractVendorID(c, repo)

    assert.Equal(t, uuid.Nil, id)
    assert.ErrorIs(t, err, ErrNotAVendor)
}

// A real database failure must not be reported as "this user is not a vendor".
func TestExtractVendorID_DatabaseFailure_IsNotNotAVendor(t *testing.T) {
    repo := &mockVendorRepository{
        getByOwnerIDFn: func(_ context.Context, _ uuid.UUID) (*models.Vendor, error) {
            return nil, errors.New("pq: connection refused")
        },
    }
    c := newGinContext()
    c.Set("user_id", testUserID)

    _, err := ExtractVendorID(c, repo)

    require.Error(t, err)
    assert.NotErrorIs(t, err, ErrNotAVendor)
}
