package handlers

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/eventify/backend/pkg/models"
	repoevent "github.com/eventify/backend/pkg/repository/event"
	"github.com/gin-gonic/gin"
	"github.com/rs/zerolog/log"
)

// QuoteOrder prices a cart with the same code checkout uses. It reserves nothing and writes nothing.
func (h *OrderHandler) QuoteOrder(c *gin.Context) {
	var req models.OrderQuoteRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.Validate() != nil {
		c.JSON(http.StatusBadRequest, gin.H{"status": "error", "code": "INVALID_ORDER", "message": "Invalid quote request."})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 8*time.Second)
	defer cancel()

	order, err := h.Pricing.CalculateAuthoritativeOrder(ctx, &models.OrderInitializationRequest{Items: req.Items})
	if err != nil {
		switch {
		case errors.Is(err, repoevent.ErrNotEnoughStock):
			c.JSON(http.StatusConflict, gin.H{"status": "error", "code": "SOLD_OUT", "message": "One or more items are sold out or have insufficient stock."})
		case errors.Is(err, repoevent.ErrTierUnavailable):
			c.JSON(http.StatusNotFound, gin.H{"status": "error", "code": "TICKET_UNAVAILABLE", "message": "This ticket type is no longer available."})
		default:
			log.Error().Err(err).Msg("Quote failed")
			c.JSON(http.StatusInternalServerError, gin.H{"status": "error", "code": "QUOTE_FAILED", "message": "Failed to price the order."})
		}
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "success", "data": models.BuildOrderQuote(order)})
}
