// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package upgrade

import (
	"context"
	"time"
)

const (
	// CacheTTL is how long the cache is valid.
	CacheTTL = 24 * time.Hour
)

// UpgradeCheckCache stores the result of an upgrade check.
type UpgradeCheckCache struct {
	LastCheck       time.Time `json:"lastCheck"`
	LatestVersion   string    `json:"latestVersion"`
	CurrentVersion  string    `json:"currentVersion"`
	UpdateAvailable bool      `json:"updateAvailable"`
}

// IsCacheValid checks if the cache is still valid (not expired).
func IsCacheValid(cache *UpgradeCheckCache) bool {
	if cache == nil {
		return false
	}
	return time.Since(cache.LastCheck) < CacheTTL
}

// CheckAndUpdateCache is retained for compatibility. A manual deployment
// has no remote release feed to refresh.
func CheckAndUpdateCache(context.Context, CacheStore, string) (*UpgradeCheckCache, error) {
	return nil, nil
}

// GetCachedUpdateInfo ignores even fresh entries. Legacy caches do not
// identify the release source, so an offer may belong to upstream.
func GetCachedUpdateInfo(CacheStore) *UpgradeCheckCache {
	return nil
}
