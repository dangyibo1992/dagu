// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { ConnectionProviderName } from '@/api/v1/schema';

export type WizardStep =
  | 'gallery'
  | 'services'
  | 'agents'
  | 'app'
  | 'oauth2-app'
  | 'oauth2-connection'
  | 'mcp'
  | 'model';

// The editor can check provider availability without loading the dialog.
export const WIZARD_STARTS: Partial<
  Record<ConnectionProviderName, WizardStep>
> = {
  [ConnectionProviderName.google]: 'services',
  [ConnectionProviderName.mcp]: 'mcp',
  [ConnectionProviderName.oauth2]: 'oauth2-app',
  [ConnectionProviderName.model]: 'model',
};

export function hasWizard(provider: ConnectionProviderName): boolean {
  return WIZARD_STARTS[provider] !== undefined;
}
