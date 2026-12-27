// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

package upgrade

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/Masterminds/semver/v3"
	"github.com/dagucloud/dagu/v2/internal/cmn/fileutil"
)

// Options configures the upgrade operation.
type Options struct {
	TargetVersion     string // Empty = latest
	CheckOnly         bool
	DryRun            bool
	CreateBackup      bool
	Force             bool
	IncludePreRelease bool
	OnProgress        func(downloaded, total int64)
}

// ReleaseInfo contains pre-fetched release data to avoid multiple API calls.
type ReleaseInfo struct {
	Release       *Release
	Checksums     map[string]string
	Asset         *Asset
	TargetVersion *semver.Version
}

// Result contains the result of an upgrade operation.
type Result struct {
	CurrentVersion         string
	TargetVersion          string
	UpgradeNeeded          bool
	WasUpgraded            bool
	BackupPath             string
	DryRun                 bool
	AssetName              string
	AssetSize              int64
	DownloadURL            string
	ExecutablePath         string
	SpecificVersionRequest bool
}

// InstallMethod represents how dagu was installed.
type InstallMethod int

const (
	InstallMethodUnknown InstallMethod = iota
	InstallMethodBinary
	InstallMethodHomebrew
	InstallMethodSnap
	InstallMethodContainer
	InstallMethodGoInstall
	InstallMethodDesktop
	InstallMethodApt
	InstallMethodDnf
	InstallMethodManagedCopy
)

// installOwnerFile is the marker in the folder of the executable that names
// who installed it and updates it.
const installOwnerFile = "install-owner"

// installOwnerMethods are the install methods an install-owner marker can
// name. The marker holds the method's name.
var installOwnerMethods = []InstallMethod{
	InstallMethodDesktop,
	InstallMethodApt,
	InstallMethodDnf,
	InstallMethodManagedCopy,
}

// containerMarkerFiles are created inside containers by Docker and Podman.
var containerMarkerFiles = []string{"/.dockerenv", "/run/.containerenv"}

var installMethodNames = map[InstallMethod]string{
	InstallMethodUnknown:     "unknown",
	InstallMethodBinary:      "binary",
	InstallMethodHomebrew:    "homebrew",
	InstallMethodSnap:        "snap",
	InstallMethodContainer:   "container",
	InstallMethodGoInstall:   "go install",
	InstallMethodDesktop:     "desktop",
	InstallMethodApt:         "apt",
	InstallMethodDnf:         "dnf",
	InstallMethodManagedCopy: "managed-copy",
}

// ManualUpdateReason is shared by the CLI, web API and MCP. Upstream tags
// and package manager commands may replace this fork with a different build.
const ManualUpdateReason = "This independent Dagu fork does not check for or install upstream releases. Deploy a reviewed build of this fork manually."

// String returns a human-readable name for the install method.
func (m InstallMethod) String() string {
	if name, ok := installMethodNames[m]; ok {
		return name
	}
	return "unknown"
}

// UpgradeCommand stays empty until this fork has its own release channel.
func (InstallMethod) UpgradeCommand() string { return "" }

// DetectInstallMethod checks how dagu was installed. An install-owner marker
// in the folder of the executable, or in Contents/Resources for an
// executable in Contents/MacOS of a macOS app bundle, decides it before any
// other sign.
func DetectInstallMethod() InstallMethod {
	execPath, err := GetExecutablePath()
	if err != nil {
		return InstallMethodUnknown
	}
	return detectInstallMethod(execPath)
}

func detectInstallMethod(execPath string) InstallMethod {
	if method, ok := installOwner(installOwnerDir(execPath)); ok {
		return method
	}

	// Homebrew: path contains "/Cellar/" or "/homebrew/"
	if strings.Contains(execPath, "/Cellar/") || strings.Contains(execPath, "/homebrew/") {
		return InstallMethodHomebrew
	}

	// Snap: path starts with "/snap/" or SNAP env var exists
	if strings.HasPrefix(execPath, "/snap/") || os.Getenv("SNAP") != "" {
		return InstallMethodSnap
	}

	if runningInContainer() {
		return InstallMethodContainer
	}

	// Go install: path in GOPATH/bin or GOBIN
	gopath := os.Getenv("GOPATH")
	gobin := os.Getenv("GOBIN")
	if gobin != "" && strings.HasPrefix(execPath, gobin) {
		return InstallMethodGoInstall
	}
	if gopath != "" && strings.HasPrefix(execPath, filepath.Join(gopath, "bin")) {
		return InstallMethodGoInstall
	}

	return InstallMethodBinary
}

// installOwnerDir returns the folder that holds the install-owner marker of
// the executable at execPath. Contents/MacOS of a signed macOS app bundle
// holds only code, so the marker of an executable there lies in
// Contents/Resources.
func installOwnerDir(execPath string) string {
	dir := filepath.Dir(execPath)
	contents := filepath.Dir(dir)
	if filepath.Base(dir) == "MacOS" && filepath.Base(contents) == "Contents" &&
		strings.HasSuffix(filepath.Dir(contents), ".app") {
		return filepath.Join(contents, "Resources")
	}
	return dir
}

// installOwner returns the install method that the install-owner marker in
// dir names. A missing marker, or one with any other content, names none.
func installOwner(dir string) (InstallMethod, bool) {
	data, err := fileutil.ReadFile(filepath.Join(dir, installOwnerFile))
	if err != nil {
		return InstallMethodUnknown, false
	}
	value := strings.TrimSpace(string(data))
	for _, method := range installOwnerMethods {
		if method.String() == value {
			return method, true
		}
	}
	return InstallMethodUnknown, false
}

// runningInContainer reports whether dagu runs in an application container,
// which is updated by pulling a new image rather than replacing its binary.
func runningInContainer() bool {
	// Kubernetes sets this in every pod, whichever container runtime runs it.
	if os.Getenv("KUBERNETES_SERVICE_HOST") != "" {
		return true
	}
	for _, marker := range containerMarkerFiles {
		if _, err := os.Stat(marker); err == nil {
			return true
		}
	}
	return false
}

// CanSelfUpgrade always declines and explains how to update this fork.
func CanSelfUpgrade() (bool, string) {
	return canSelfUpgrade(DetectInstallMethod())
}

func canSelfUpgrade(method InstallMethod) (bool, string) {
	// Identify the owner without directing users to an upstream package.
	var owner string
	switch method {
	case InstallMethodDesktop:
		owner = "Installed with Dagu Desktop. "
	case InstallMethodApt:
		owner = "Installed with apt. "
	case InstallMethodDnf:
		owner = "Installed with dnf. "
	case InstallMethodManagedCopy:
		owner = "Managed by Dagu Desktop. "
	case InstallMethodUnknown, InstallMethodBinary, InstallMethodHomebrew, InstallMethodSnap, InstallMethodGoInstall, InstallMethodContainer:
	}
	return false, owner + ManualUpdateReason
}

// formatVersion ensures the version has a "v" prefix for consistent display.
func formatVersion(v string) string {
	if !strings.HasPrefix(v, "v") {
		return "v" + v
	}
	return v
}

// FormatResult keeps older callers from advertising an upstream target
// when passed a result prepared before the fork.
func FormatResult(r *Result) string {
	return fmt.Sprintf("Current version: %s\n%s\n", formatVersion(r.CurrentVersion), ManualUpdateReason)
}

// FormatCheckResult uses the same guidance for legacy check-only requests.
func FormatCheckResult(r *Result) string { return FormatResult(r) }

// FetchReleaseInfo retains the pre-fork API without querying any release service.
func FetchReleaseInfo(context.Context, Options) (*ReleaseInfo, error) {
	return nil, errors.New(ManualUpdateReason)
}

// UpgradeWithReleaseInfo also refuses pre-fetched releases. A caller cannot
// bypass the manual deployment policy with a cached asset or a forced version.
func UpgradeWithReleaseInfo(context.Context, Options, *ReleaseInfo, CacheStore) (*Result, error) {
	return nil, errors.New(ManualUpdateReason)
}
