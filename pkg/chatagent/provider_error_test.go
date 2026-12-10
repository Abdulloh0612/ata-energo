package chatagent

import (
	"github.com/gofiber/fiber/v2"
	"strings"
	"testing"
)

func TestProviderError(t *testing.T) {
	for _, tc := range []struct {
		status int
		body   string
		want   int
	}{
		{429, `{"error":{"type":"insufficient_quota","code":"credit_balance_exhausted"}}`, 402},
		{429, `{"error":{"code":"rate_limit_exceeded"}}`, 429},
		{503, "unavailable", 502},
	} {
		e := providerError(tc.status, strings.NewReader(tc.body)).(*fiber.Error)
		if e.Code != tc.want {
			t.Errorf("provider status %d: got %d want %d", tc.status, e.Code, tc.want)
		}
	}
}
