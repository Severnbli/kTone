import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider';
import { DEFAULT_SETTINGS } from '../settings';
import { PartyPreview } from './PartyPreview';

function setup() {
  render(
    <I18nProvider lang="en">
      <PartyPreview settings={{ ...DEFAULT_SETTINGS, lang: 'en', naming: 'letter' }} />
    </I18nProvider>,
  );
  const button = (name: string) => screen.getByRole('button', { name });
  const click = (name: string) => fireEvent.click(button(name));
  const tab = (name: string) => screen.getByRole('tab', { name });
  const fill = (name: string | RegExp, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  return { button, click, tab, fill };
}

it('keeps the rehearsal and participants when the host changes mode', () => {
  const { button, click, tab, fill } = setup();
  click('Party');
  fill('Display name', 'Sam');
  click('Create room');
  const lobby = within(screen.getByRole('dialog'));
  expect(lobby.getByRole('link')).toHaveAttribute(
    'href',
    expect.stringContaining('/party.html?room=KT4028'),
  );
  expect(lobby.getByRole('img')).toHaveAttribute('src', expect.stringMatching(/^data:image\/gif/));
  fill('Part Alex', 'P2');
  click('Return to rehearsal');
  expect(screen.getByText('A4 · +3 ¢')).toBeVisible();
  expect(screen.getByTestId('note-hz')).toHaveTextContent('440.8');
  expect(screen.getByText(/Uncertain/)).toBeVisible();
  fireEvent.click(tab('Practice'));
  click('First entries');
  fill('Position', '0.5');
  fill('Semitones', '1');
  click('Play');
  fireEvent.click(tab('Tuner'));
  expect(button('Party · 4')).toBeVisible();
  fireEvent.click(tab('Practice'));
  expect(button('Play')).toBeEnabled();
  expect(screen.getByText(/Last attempt/)).toBeVisible();
  expect(screen.getByLabelText('Semitones')).toHaveValue('1');
  const position = screen.getByLabelText('Position') as HTMLInputElement;
  expect(Number(position.value)).toBeGreaterThanOrEqual(0.5);
  fill('View as', '1');
  expect(tab('Tuner')).toBeDisabled();
  expect(button('Play')).toBeDisabled();
  expect(screen.getByLabelText('Position')).toBeDisabled();
  expect(screen.getByText('First entries · Lower')).toBeVisible();
  fill('View as', '0');
  click('Party · 4');
  click('Remove Theo');
  click('Return to rehearsal');
  expect(button('Party · 3')).toBeVisible();
  expect(screen.getByText(/Last attempt/)).toBeVisible();
});

it('joins from practice, handles reconnect without duplicate members and leaves', () => {
  const { button, click, tab, fill } = setup();
  fireEvent.click(tab('Practice'));
  click('Party');
  fill('Display name', 'Ira');
  fill(/Room code/, 'bad');
  click('Join');
  expect(screen.getByRole('alert')).toBeVisible();
  fill(/Room code/, 'kt4028');
  click('Join');
  click('Return to rehearsal');
  expect(button('Play')).toBeDisabled();
  click('Disconnect');
  expect(button('Microphone')).toBeDisabled();
  click('Reconnect');
  expect(button('Party · 4')).toBeVisible();
  expect(button('Microphone')).toHaveAttribute('aria-pressed', 'false');
  click('Party · 4');
  click('Leave');
  expect(button('Party')).toBeVisible();
});
