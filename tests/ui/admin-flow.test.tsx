import { FundFlow } from '@/app/(admin)/admin/gifts/_components/FundFlow';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminFlow } from '@/components/admin/flow/AdminFlow';
import { CheckField, Consequences, TextField } from '@/components/admin/flow/fields';

/*
 * The admin flow kit (src/components/admin/flow). These are the guarantees every console screen
 * leans on, so they are tested once, here, rather than per screen:
 *
 *   - a destructive flow changes nothing until its box is ticked (this replaced the server actions'
 *     `confirm=yes` check when the screens moved from posted forms to flows);
 *   - an unready step says why instead of sitting behind a disabled button;
 *   - a create/edit draft survives closing the sheet, and a destructive one keeps nothing;
 *   - a capability that needs a fresh session sends the admin to /step-up with the draft kept;
 *   - `result` keeps the sheet open on a Done panel; `load` fills the form when it opens.
 */

const push = vi.fn();
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh }) }));

const fetchMock = vi.fn();

beforeAll(() => {
  // jsdom has <dialog> but not its modal API.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

beforeEach(() => {
  fetchMock.mockReset();
  push.mockReset();
  refresh.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  window.sessionStorage.clear();
});

afterEach(() => vi.unstubAllGlobals());

const answer = (body: unknown) => Promise.resolve({ json: () => Promise.resolve(body) } as Response);
const sentTo = (i = 0) => String(fetchMock.mock.calls[i]?.[0]);
const sentBody = (i = 0) => JSON.parse(String((fetchMock.mock.calls[i]?.[1] as RequestInit).body)) as { input: unknown; confirmationToken?: string };

function DeleteThing() {
  return (
    <AdminFlow<{ confirmed: boolean }>
      id="test:delete"
      tone="danger"
      title="Delete the thing"
      trigger={{ label: 'Delete', variant: 'danger', accessibleName: 'Delete the thing' }}
      initial={{ confirmed: false }}
      steps={[
        {
          title: 'Delete the thing?',
          fields: ['confirmed'],
          render: (ctx) => (
            <>
              <Consequences>
                <p>It is gone for good.</p>
              </Consequences>
              <CheckField ctx={ctx} name="confirmed" label="Yes, delete the thing" />
            </>
          ),
          ready: (v) => v.confirmed,
          readyHint: { field: 'confirmed', message: 'Tick the box to confirm.' },
        },
      ]}
      submit={{ label: 'Delete the thing', capability: 'admin_delete_thing', success: 'Deleted.', input: () => ({ id: 't1' }) }}
    />
  );
}

function NameThing({ result, load, name = '', secret }: { result?: boolean; load?: () => Promise<Partial<{ name: string }> | string>; name?: string; secret?: boolean }) {
  return (
    <AdminFlow<{ name: string }>
      id="test:name"
      secret={secret}
      title="Name the thing"
      trigger={{ label: 'Name it' }}
      initial={{ name }}
      load={load}
      steps={[{ title: 'The name', fields: ['name'], render: (ctx) => <TextField ctx={ctx} name="name" label="Name" /> }]}
      submit={{
        label: 'Save',
        capability: 'admin_name_thing',
        success: 'Saved.',
        input: (v) => ({ name: v.name }),
        ...(result ? { result: () => <p>Shown once: abc123</p> } : {}),
      }}
    />
  );
}

describe('admin flow kit', () => {
  it('a destructive flow changes nothing until its box is ticked, and says so', async () => {
    render(<DeleteThing />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete the thing' }));
    // The trigger and the sheet's red button share the name; the sheet's is the last one.
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete the thing' }).at(-1)!);
    expect(await screen.findByText('Tick the box to confirm.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockReturnValueOnce(answer({ ok: true, data: { deleted: true } }));
    fireEvent.click(screen.getByLabelText('Yes, delete the thing'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete the thing' }).at(-1)!);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(sentTo()).toBe('/api/capabilities/admin_delete_thing');
    expect(sentBody().input).toEqual({ id: 't1' });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    // A destructive flow never leaves a draft behind.
    expect(window.sessionStorage.length).toBe(0);
  });

  it('keeps a create/edit draft when the sheet is closed, and resumes it', async () => {
    const { unmount } = render(<NameThing />);
    fireEvent.click(screen.getByRole('button', { name: 'Name it' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Half typed' } });
    fireEvent.click(screen.getByRole('button', { name: /^Close/ }));
    await waitFor(() => expect(window.sessionStorage.getItem('wedding.admin-flow:test:name')).toContain('Half typed'));
    expect(screen.getByRole('button', { name: /^Continue: name it/ })).toBeTruthy();
    unmount();

    // A reload: a fresh tree finds the draft and offers to continue it.
    render(<NameThing />);
    fireEvent.click(await screen.findByRole('button', { name: /^Continue: name it/ }));
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Half typed');
  });

  it('sends a stale session to /step-up with the draft kept for the way back', async () => {
    render(<NameThing />);
    fireEvent.click(screen.getByRole('button', { name: 'Name it' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Kept' } });
    fetchMock.mockReturnValueOnce(answer({ ok: false, error: { code: 'step_up_required', message: 'Confirm it is you.' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/step-up\?next=/)));
    const draft = JSON.parse(window.sessionStorage.getItem('wedding.admin-flow:test:name') ?? '{}') as { stepUp?: boolean; values?: { name: string } };
    expect(draft).toMatchObject({ stepUp: true, values: { name: 'Kept' } });
  });

  it('renders a sheet only while it is open, and focuses its heading each time it opens', async () => {
    render(<NameThing />);
    // Closed, a flow is its trigger: none of the form is in the page.
    expect(screen.queryByLabelText('Name')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Name it' }));
    expect(screen.getByLabelText('Name')).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.textContent).toBe('The name'));
    fireEvent.click(screen.getByRole('button', { name: /^Close/ }));
    // The close animation's time (260 ms at most), then the form is gone again.
    await waitFor(() => expect(screen.queryByLabelText('Name')).toBeNull(), { timeout: 1000 });
    fireEvent.click(screen.getByRole('button', { name: 'Name it' }));
    expect(screen.getByLabelText('Name')).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.textContent).toBe('The name'));
  });

  it('drops a draft an older version of a secret flow left behind', () => {
    window.sessionStorage.setItem('wedding.admin-flow:test:name', JSON.stringify({ values: { name: 'Pasted before' }, step: 0, open: true }));
    render(<NameThing secret />);
    expect(screen.queryByLabelText('Name')).toBeNull();
    expect(window.sessionStorage.getItem('wedding.admin-flow:test:name')).toBeNull();
  });

  it('keeps nothing of a secret flow, not even across a step-up', async () => {
    render(<NameThing secret />);
    fireEvent.click(screen.getByRole('button', { name: 'Name it' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'A ride code' } });
    fetchMock.mockReturnValueOnce(answer({ ok: false, error: { code: 'step_up_required', message: 'Confirm it is you.' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/step-up\?next=/)));
    expect(screen.getByText(/you will need to enter it again/)).toBeTruthy();
    expect(window.sessionStorage.length).toBe(0);
  });

  it('puts a field error from the server beside the field', async () => {
    render(<NameThing />);
    fireEvent.click(screen.getByRole('button', { name: 'Name it' }));
    fetchMock.mockReturnValueOnce(answer({ ok: false, error: { code: 'validation', message: 'Bad', details: { issues: [{ path: 'name', message: 'That name is taken.' }] } } }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('That name is taken.')).toBeTruthy();
    expect(screen.getByLabelText('Name').getAttribute('aria-invalid')).toBe('true');
  });

  it('shows a Done panel for something shown only once', async () => {
    render(<NameThing result />);
    fireEvent.click(screen.getByRole('button', { name: 'Name it' }));
    fetchMock.mockReturnValueOnce(answer({ ok: true, data: {} }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Shown once: abc123')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Saved.' })).toBeTruthy();
  });

  it('fills an edit from `load` when the sheet opens', async () => {
    const load = vi.fn(async () => ({ name: 'From the server' }));
    render(<NameThing load={load} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Name it' }));
    });
    expect(load).toHaveBeenCalledTimes(1);
    await waitFor(() => expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('From the server'));
    // Loaded values are the starting point, not an edit: nothing is kept as a draft yet.
    expect(window.sessionStorage.getItem('wedding.admin-flow:test:name')).toBeNull();
  });

  it('starts from the refreshed record after a save, not the one it opened with', async () => {
    const { rerender } = render(<NameThing name="Before" />);
    // The page refreshed after a save elsewhere: the same flow now receives the saved record.
    rerender(<NameThing name="After" />);
    fireEvent.click(screen.getByRole('button', { name: 'Name it' }));
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('After');
  });
});

it('validates and clears Joy links through the fund editor without a browser draft', async () => {
  const joyUrl = 'https://withjoy.com/example/registry?pid=00000000-0000-4000-8000-000000000001';
  const fund = { id: 'home', title: 'Home', description: null, active: true, sortOrder: 10, origin: 'admin' as const, joyUrl };
  render(<FundFlow fund={fund} label="Edit fund" takenIds={['home']} rails={[]} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit fund' }));
  const field = screen.getByLabelText(/Joy fund link/) as HTMLInputElement;
  expect(field.value).toBe(joyUrl);
  expect(field.closest('[data-private]')).toBeTruthy();
  fireEvent.change(field, { target: { value: joyUrl + '&extra=1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByText(/Paste the Joy guest link/);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(JSON.stringify(window.sessionStorage)).not.toContain('withjoy');
  fireEvent.change(field, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fetchMock.mockReturnValueOnce(answer({ ok: true, data: {} }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save fund' }));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(sentBody().input).toMatchObject({ id: 'home', joyUrl: null });
});

it('sends an exact Joy target from the fund editor only on Save', async () => {
  const joyUrl = 'https://withjoy.com/sample/registry?pid=00000000-0000-4000-8000-000000000002';
  const fund = { id: 'home', title: 'Home', description: null, active: true, sortOrder: 10, origin: 'default' as const };
  render(<FundFlow fund={fund} label="Edit fund" takenIds={['home']} rails={[]} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit fund' }));
  fireEvent.change(screen.getByLabelText(/Joy fund link/), { target: { value: joyUrl } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByText(/Contribute opens this fund on Joy/);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(JSON.stringify(window.sessionStorage)).not.toContain('withjoy');
  fetchMock.mockReturnValueOnce(answer({ ok: true, data: {} }));
  fireEvent.click(screen.getByRole('button', { name: 'Save fund' }));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(sentBody().input).toMatchObject({ id: 'home', joyUrl });
});
