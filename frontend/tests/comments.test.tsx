import type { ApplicationComment, ApplicationComments } from '@heron/shared';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  findMentionedIds,
  findStartedMention,
  splitByMentions,
  suggestPeople,
} from '../src/features/comments/mentions';
import { anApplication } from './support/applications';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { officer } from './support/users';

const amara = { id: 5, name: 'Amara Okafor' };
const ann = { id: 6, name: 'Ann' };
const annLee = { id: 7, name: 'Ann Lee' };

const question: ApplicationComment = {
  id: 1,
  at: '2026-12-29T10:00:00.000Z',
  author: amara,
  body: '@Ann Lee is the budget right?',
  mentions: [annLee],
};

function someComments(differences: Partial<ApplicationComments> = {}): ApplicationComments {
  return {
    comments: [question],
    areOthersHidden: false,
    mentionable: [amara, ann, annLee],
    ...differences,
  };
}

/** Opens the comments of an application. */
async function openComments(answer = someComments()) {
  const api = startFakeApi(officer);
  const application = anApplication({ id: 12 });
  api.on('GET /api/applications/12', () => ok(application));
  api.on('GET /api/applications/12/comments', () => ok(answer));
  const { user } = renderApp('/applications/12');
  await user.click(await screen.findByRole('tab', { name: 'Comments' }));
  const field = await screen.findByRole('textbox', { name: 'Your comment' });
  return { api, user, field };
}

/** The names in the list below the field, each after its initials. Empty if there is no list. */
function suggestions() {
  const list = screen.queryByRole('listbox', { name: 'People to mention' });
  return list
    ? within(list)
        .getAllByRole('option')
        .map(({ textContent }) => textContent)
    : [];
}

describe('The comments on an application', () => {
  it('show who wrote what, with the people they mention standing out', async () => {
    await openComments();
    const comment = within(screen.getByRole('list', { name: 'Comments' })).getByRole('listitem');
    expect(comment).toHaveTextContent('Amara Okafor');
    expect(comment).toHaveTextContent('@Ann Lee is the budget right?');
    expect(within(comment).getByText('@Ann Lee').tagName).toBe('SPAN');
  });

  it('say so when there are none, or when some are left out', async () => {
    await openComments(someComments({ comments: [] }));
    expect(screen.getByText('Nobody has commented on this application yet.')).toBeVisible();
  });

  it('explain why those of others are left out', async () => {
    await openComments(someComments({ comments: [], areOthersHidden: true }));
    expect(screen.getByText(/left out until you have given your review/)).toBeVisible();
    expect(screen.queryByText(/Nobody has commented/)).not.toBeInTheDocument();
  });

  it('can be added to, with a name from the list', async () => {
    const { api, user, field } = await openComments();
    const answer: ApplicationComment = {
      id: 2,
      at: '2026-12-30T10:00:00.000Z',
      author: { id: officer.id, name: officer.name },
      body: 'Thanks @Ann Lee for asking',
      mentions: [annLee],
    };
    api.on('POST /api/applications/12/comments', () =>
      ok(someComments({ comments: [question, answer] })),
    );

    await user.type(field, 'Thanks @an');
    expect(suggestions()).toEqual(['AAnn', 'ALAnn Lee']);
    await user.keyboard('{ArrowDown}{Enter}for asking');
    expect(field).toHaveValue('Thanks @Ann Lee for asking');
    expect(field).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Add comment' }));

    expect(await screen.findByText('Comment added.')).toBeVisible();
    expect(api.received('POST /api/applications/12/comments')).toEqual([
      { body: 'Thanks @Ann Lee for asking', mentionedUserIds: [annLee.id] },
    ]);
    expect(field).toHaveValue('');
    const list = screen.getByRole('list', { name: 'Comments' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  });

  it('close the list of names with Escape, and stay open themselves', async () => {
    const { user, field } = await openComments();
    await user.type(field, '@ok');
    expect(suggestions()).toEqual(['AOAmara Okafor']);
    await user.keyboard('{Escape}');
    expect(suggestions()).toEqual([]);
    expect(field).toHaveValue('@ok');
    expect(screen.getByRole('dialog')).toBeVisible();
  });

  it('take a name by mouse, in the middle of a text', async () => {
    const { user, field } = await openComments();
    await user.type(field, 'Ask @ first');
    expect(suggestions()).toEqual([]);
    await user.type(field, 'am', { initialSelectionStart: 5, initialSelectionEnd: 5 });
    await user.click(screen.getByRole('option', { name: 'Amara Okafor' }));
    expect(field).toHaveValue('Ask @Amara Okafor first');
  });

  it('keep the text when it is refused', async () => {
    const { api, user, field } = await openComments();
    await user.click(screen.getByRole('button', { name: 'Add comment' }));
    expect(await screen.findByText('Write a comment')).toBeVisible();

    api.on('POST /api/applications/12/comments', () =>
      refusal(422, 'Some values are not valid', {
        details: { fields: { mentionedUserIds: "You mentioned someone who can't read this" } },
      }),
    );
    await user.type(field, 'Hello');
    await user.click(screen.getByRole('button', { name: 'Add comment' }));
    expect(await screen.findByText("You mentioned someone who can't read this")).toBeVisible();
    expect(field).toHaveValue('Hello');
  });
});

describe('Mentions', () => {
  const people = [amara, ann, annLee, { id: 8, name: 'Dr. X (Old)' }];

  it('are full names after an @, the longest that fits', () => {
    expect(findMentionedIds('@Ann Lee, @Dr. X (Old) and @Ann', people)).toEqual([6, 7, 8]);
    expect(findMentionedIds('@Ann Lee', people)).toEqual([7]);
    expect(findMentionedIds('Anna, @Anna, mail@Ann or @Bob', people)).toEqual([]);
    expect(findMentionedIds('@Ann', [])).toEqual([]);
  });

  it('mean everyone with that name', () => {
    expect(findMentionedIds('@Ann', [ann, { id: 9, name: 'Ann' }])).toEqual([6, 9]);
  });

  it('cut a text into parts that together are the text', () => {
    expect(splitByMentions('Hi @Ann, ok?', people)).toEqual([
      { text: 'Hi ', isMention: false },
      { text: '@Ann', isMention: true },
      { text: ', ok?', isMention: false },
    ]);
  });

  it('are suggested by the start of any part of a name', () => {
    const suggest = (text: string) => {
      const started = findStartedMention(text, text.length);
      return started && suggestPeople(people, started).map(({ id }) => id);
    };
    expect(suggest('@')).toEqual([5, 6, 7, 8]);
    expect(suggest('Hi @LEE')).toEqual([7]);
    expect(suggest('Hi @Ann Lee')).toEqual([7]);
    // Finished: a space follows the name.
    expect(suggest('Hi @Ann Lee ')).toEqual([]);
    expect(suggest('me@ann')).toBeUndefined();
    expect(suggest('no mention')).toBeUndefined();
  });
});
