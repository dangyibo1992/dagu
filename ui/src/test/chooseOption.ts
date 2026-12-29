// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { screen, within } from '@testing-library/react';
import userEvent from '@/test/userEvent';

export async function chooseOption(
  trigger: HTMLElement,
  name: string | RegExp
) {
  const user = userEvent.setup();
  await user.click(trigger);
  const list = await screen.findByRole('listbox');
  await user.click(await within(list).findByRole('option', { name }));
}
