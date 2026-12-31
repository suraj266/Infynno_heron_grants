import type { CreatedWebhook, LoggedDelivery, Page, Webhook } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin, officer } from './support/users';

const finance: Webhook = {
  id: 1,
  url: 'https://finance.riverside.example/hooks',
  events: ['application.awarded', 'application.disbursed'],
  enabled: true,
  createdAt: '2026-12-01T09:00:00.000Z',
  lastDelivery: {
    event: 'application.awarded',
    status: 'delivered',
    attempts: 1,
    statusCode: 204,
    error: null,
    createdAt: '2026-12-30T14:32:00.000Z',
  },
};
const website: Webhook = {
  ...finance,
  id: 2,
  url: 'https://www.riverside.example/news',
  events: ['application.status_changed'],
  lastDelivery: {
    event: 'application.status_changed',
    status: 'pending',
    attempts: 3,
    statusCode: 500,
    error: 'It answered with status 500',
    createdAt: '2026-12-30T14:32:00.000Z',
  },
};
const SECRET = 'whsec_only-shown-once';

function startWebhooksApi(webhooks: Webhook[] = [finance, website]) {
  const api = startFakeApi(admin);
  api.on('GET /api/webhooks', () => ok(webhooks));
  return api;
}

/** The card of a webhook, which is named after its address. */
async function card({ url }: Webhook) {
  return within(await screen.findByRole('region', { name: url }));
}

async function openNewWebhook(user: UserEvent) {
  await user.click(await screen.findByRole('button', { name: 'New webhook' }));
  return within(screen.getByRole('dialog', { name: 'New webhook' }));
}

describe('the list of webhooks', () => {
  it('shows what each is told, and whether the last delivery arrived', async () => {
    startWebhooksApi();
    renderApp('/webhooks');

    const arrived = await card(finance);
    expect(arrived.getByRole('list', { name: 'Events' })).toHaveTextContent(
      'Grant awardedGrant paid',
    );
    expect(arrived.getByRole('group', { name: 'Last delivery' })).toHaveTextContent(
      'DeliveredGrant awarded, 30 Dec 2026, 14:32',
    );
    const waiting = await card(website);
    expect(waiting.getByRole('group', { name: 'Last delivery' })).toHaveTextContent(
      'It answered with status 500. Tried 3 times so far.',
    );
  });

  it('says what webhooks are for while there are none', async () => {
    startWebhooksApi([]);
    renderApp('/webhooks');
    expect(await screen.findByText(/No webhooks yet/)).toBeInTheDocument();
  });

  it('is only for people who may manage webhooks', async () => {
    startFakeApi(officer);
    renderApp('/webhooks');
    expect(await screen.findByRole('heading', { level: 1 })).not.toHaveTextContent('Webhooks');
    expect(screen.queryByRole('link', { name: 'Webhooks' })).not.toBeInTheDocument();
  });
});

describe('a new webhook', () => {
  it('shows its secret once, with a way to copy it', async () => {
    const api = startWebhooksApi([]);
    const { url, events } = finance;
    api.on('POST /api/webhooks', () =>
      ok({ ...finance, lastDelivery: null, secret: SECRET } satisfies CreatedWebhook),
    );
    const { user } = renderApp('/webhooks');
    const drawer = await openNewWebhook(user);

    await user.type(drawer.getByRole('textbox', { name: 'Address' }), url);
    await user.click(drawer.getByRole('checkbox', { name: /Grant paid/ }));
    await user.click(drawer.getByRole('checkbox', { name: /Grant awarded/ }));
    await user.click(drawer.getByRole('button', { name: 'Add webhook' }));

    const added = within(await screen.findByRole('dialog', { name: 'Webhook added' }));
    expect(api.received('POST /api/webhooks')).toEqual([{ url, events }]);
    expect(added.getByText(SECRET)).toBeInTheDocument();
    await user.click(added.getByRole('button', { name: 'Copy secret' }));
    expect(await navigator.clipboard.readText()).toBe(SECRET);

    await user.click(added.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
  });

  it('shows at the field what is wrong, before and after asking the API', async () => {
    const api = startWebhooksApi([]);
    const message = 'This address leads to a private network, which webhooks may not reach';
    api.on('POST /api/webhooks', () =>
      refusal(422, 'Some values are not valid', { details: { fields: { url: message } } }),
    );
    const { user } = renderApp('/webhooks');
    const drawer = await openNewWebhook(user);
    const address = drawer.getByRole('textbox', { name: 'Address' });

    await user.type(address, 'https://10.0.0.1/');
    await user.click(drawer.getByRole('button', { name: 'Add webhook' }));
    expect(drawer.getByText('Choose at least one event')).toBeInTheDocument();
    expect(api.received('POST /api/webhooks')).toEqual([]);

    await user.click(drawer.getByRole('checkbox', { name: /Grant paid/ }));
    await user.click(drawer.getByRole('button', { name: 'Add webhook' }));
    await waitFor(() =>
      expect(address).toHaveAccessibleDescription(expect.stringContaining(message) as string),
    );
    expect(address).toHaveFocus();
  });
});

describe('the deliveries of a webhook', () => {
  const failed: LoggedDelivery = {
    id: 12,
    event: 'application.awarded',
    status: 'failed',
    attempts: 8,
    statusCode: 503,
    error: 'It answered with status 503',
    createdAt: '2026-12-29T10:00:00.000Z',
    deliveredAt: null,
    application: { id: 7, name: 'Reading Rooms on Wheels' },
  };
  const arrived: LoggedDelivery = {
    ...failed,
    id: 11,
    status: 'delivered',
    attempts: 1,
    statusCode: 204,
    error: null,
    deliveredAt: '2026-12-28T10:00:02.000Z',
    application: { id: 6, name: 'Warm Kitchens' },
  };

  async function openDeliveries(user: UserEvent) {
    await user.click(
      (await card(finance)).getByRole('button', { name: `All deliveries to ${finance.url}` }),
    );
    return within(screen.getByRole('dialog', { name: 'Deliveries' }));
  }

  it('are listed with how each went, and older ones on request', async () => {
    const api = startWebhooksApi();
    api.on('GET /api/webhooks/1/deliveries', (_body, query) =>
      ok(
        query.get('cursor') === 'older'
          ? ({ items: [arrived], nextCursor: null } satisfies Page<LoggedDelivery>)
          : ({ items: [failed], nextCursor: 'older' } satisfies Page<LoggedDelivery>),
      ),
    );
    const { user } = renderApp('/webhooks');
    const drawer = await openDeliveries(user);

    expect(await drawer.findByRole('listitem')).toHaveTextContent(
      /Reading Rooms on Wheels.*Failed.*It answered with status 503.*8 attempts, answered 503/,
    );
    await user.click(drawer.getByRole('button', { name: 'Load more' }));
    expect(await drawer.findByRole('link', { name: 'Warm Kitchens' })).toHaveAttribute(
      'href',
      '/applications/6',
    );
    expect(drawer.getAllByRole('listitem')).toHaveLength(2);
  });

  it('can be sent again', async () => {
    const api = startWebhooksApi();
    let delivery = failed;
    api.on('GET /api/webhooks/1/deliveries', () => ok({ items: [delivery], nextCursor: null }));
    api.on('POST /api/webhooks/1/deliveries/12/resend', () => {
      delivery = { ...failed, status: 'pending', attempts: 0, statusCode: null, error: null };
      return ok(delivery);
    });
    const { user } = renderApp('/webhooks');
    const drawer = await openDeliveries(user);

    await user.click(await drawer.findByRole('button', { name: /^Send again/ }));

    expect(await drawer.findByText('Waiting')).toBeInTheDocument();
    expect(drawer.queryByRole('button', { name: /^Send again/ })).not.toBeInTheDocument();
    expect(api.received('POST /api/webhooks/1/deliveries/12/resend')).toHaveLength(1);
  });

  it('stay as they are if the API refuses, and say why', async () => {
    const api = startWebhooksApi();
    api.on('GET /api/webhooks/1/deliveries', () => ok({ items: [failed], nextCursor: null }));
    api.on('POST /api/webhooks/1/deliveries/12/resend', () =>
      refusal(409, 'Turn this webhook on before you send again'),
    );
    const { user } = renderApp('/webhooks');
    const drawer = await openDeliveries(user);

    await user.click(await drawer.findByRole('button', { name: /^Send again/ }));

    expect(await drawer.findByRole('alert')).toHaveTextContent('Turn this webhook on');
    expect(drawer.getByText('Failed')).toBeInTheDocument();
  });
});

describe('an existing webhook', () => {
  it('can get another address and other events', async () => {
    const api = startWebhooksApi();
    api.on('PATCH /api/webhooks/1', (body) => ok({ ...finance, ...(body as Partial<Webhook>) }));
    const { user } = renderApp('/webhooks');
    await user.click((await card(finance)).getByRole('button', { name: `Edit ${finance.url}` }));
    const drawer = within(screen.getByRole('dialog', { name: 'Edit webhook' }));

    const address = drawer.getByRole('textbox', { name: 'Address' });
    await user.clear(address);
    await user.type(address, 'https://pay.riverside.example/');
    await user.click(drawer.getByRole('checkbox', { name: /Grant awarded/ }));
    await user.click(drawer.getByRole('button', { name: 'Save webhook' }));

    expect(
      await screen.findByRole('region', { name: 'https://pay.riverside.example/' }),
    ).toBeInTheDocument();
    expect(api.received('PATCH /api/webhooks/1')).toEqual([
      { url: 'https://pay.riverside.example/', events: ['application.disbursed'] },
    ]);
  });

  it('can be turned off, and stays on if the API refuses', async () => {
    const api = startWebhooksApi();
    api.on('PATCH /api/webhooks/1', () => refusal(503, 'Try again in a moment'));
    const { user } = renderApp('/webhooks');
    const webhook = await card(finance);
    const toggle = webhook.getByRole('switch', { name: `Send to ${finance.url}` });

    await user.click(toggle);
    expect(await webhook.findByRole('alert')).toBeInTheDocument();
    expect(toggle).toBeChecked();

    api.on('PATCH /api/webhooks/1', () => ok({ ...finance, enabled: false }));
    await user.click(toggle);
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(api.received('PATCH /api/webhooks/1').at(-1)).toEqual({ enabled: false });
  });

  it('is deleted only after asking', async () => {
    const api = startWebhooksApi();
    api.on('DELETE /api/webhooks/1', () => new Response(null, { status: 204 }));
    const { user } = renderApp('/webhooks');
    await user.click((await card(finance)).getByRole('button', { name: `Delete ${finance.url}` }));

    const dialog = within(screen.getByRole('dialog', { name: 'Delete this webhook?' }));
    expect(api.received('DELETE /api/webhooks/1')).toEqual([]);
    await user.click(dialog.getByRole('button', { name: 'Delete webhook' }));

    await waitFor(() =>
      expect(screen.queryByRole('region', { name: finance.url })).not.toBeInTheDocument(),
    );
    expect(await card(website)).toBeDefined();
  });
});
