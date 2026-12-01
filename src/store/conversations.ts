import * as Result from "effect/Result";
import { ChatNotFound, ConversationNotFound, ProjectNotFound } from "../errors.js";
import { type Chat, type Conversation, type KeptAs, type Railed, UNTITLED } from "../model.js";
import { done, found, type Kit, type Written } from "./kit.js";
import { insertConversation } from "./projects.js";
import * as rows from "./rows.js";

const fail = Result.fail;

export type Owner = { kind: "conversation"; conversation: Conversation };

const chatOf = (q: rows.Prepare, id: string): Chat | undefined => {
  const conversation = rows.conversation(q, id);
  return conversation?.kind === "chat" ? conversation : undefined;
};

/** A chat, made under `name`; `forked`, its agent Matter's to make from a fork. */
const newChat = (
  { prepare: q, write }: Kit,
  chat: Pick<Chat, "id" | "project" | "key" | "engine">,
  name: string,
  at: number,
  forked: boolean,
) =>
  write(() => {
    if (!rows.project(q, chat.project)) return fail(new ProjectNotFound({ id: chat.project }));
    insertConversation(q, chat.project, { ...chat, name }, false, at);
    if (forked) q("UPDATE conversations SET titled=1, forked=1 WHERE id=?").run(chat.id);
    return done(undefined, { project: chat.project });
  });
/** A write to a chat that is there: refused, coded, for one that isn't. */
const toChat = <A, E>(
  { prepare: q, write }: Kit,
  id: string,
  change: (chat: Chat) => Result.Result<Written<A>, E>,
) =>
  write(() => {
    const chat = chatOf(q, id);
    return chat ? change(chat) : fail(new ChatNotFound({ id }));
  });

// Reading them.

/** A conversation by its ID: a project's main one or a chat. */
const conversation =
  ({ prepare: q, read }: Kit) =>
  (id: string) =>
    found(
      read(() => rows.conversation(q, id)),
      () => new ConversationNotFound({ id }),
    );
const chat =
  ({ prepare: q, read }: Kit) =>
  (id: string) =>
    found(
      read(() => chatOf(q, id)),
      () => new ChatNotFound({ id }),
    );
const conversationsOfProject =
  ({ prepare: q, read }: Kit) =>
  (project: string) =>
    read(() => rows.conversationsOf(q, project));
/** The project's chat with no title yet: the one a new chat opens again. */
const untitledChat =
  ({ prepare: q, read }: Kit) =>
  (project: string) =>
    read(
      () =>
        q(
          "SELECT id FROM conversations WHERE project=? AND main=0 AND titled=0 ORDER BY at LIMIT 1",
        )
          .pluck()
          .get(project) as string | undefined,
    );

const owner =
  ({ prepare: q, read }: Kit) =>
  (key: string) =>
    read((): Owner | undefined => {
      const conversation = rows.conversationOfKey(q, key);
      if (conversation) return { kind: "conversation", conversation };
      return undefined;
    });

// Making and forking chats.

/** A chat, untitled until its first message or the person names it. */
const createChat =
  (kit: Kit) => (chat: Pick<Chat, "id" | "project" | "key" | "engine">, at: number) =>
    newChat(kit, chat, UNTITLED, at, false);
/** A chat the person's fork of one of the project's agents makes, titled,
 * its agent Matter's to make under `key`: until Projects finds it there
 * (`forkFound`), it is opened by its key alone, never made afresh. */
const forkChat =
  (kit: Kit) =>
  (chat: Pick<Chat, "id" | "project" | "key" | "engine">, title: string, at: number) =>
    newChat(kit, chat, title, at, true);
/** Whether the chat waits on the agent its fork has Matter make. */
/** The IDs of the conversations written to since `since`, by the person as
 * their journal said (`person_at`) or as made, that aren't archived. */
const writtenSince =
  ({ prepare: q, read }: Kit) =>
  (since: number) =>
    read(
      () =>
        q(
          "SELECT id FROM conversations WHERE archived IS NULL AND max(person_at, at) >= ? ORDER BY at",
        )
          .pluck()
          .all(since) as string[],
    );
const awaitsFork =
  ({ prepare: q, read }: Kit) =>
  (id: string) =>
    read(() => q("SELECT forked FROM conversations WHERE id=?").pluck().get(id) === 1);
/** Projects found the agent Matter made for the chat's fork. */
const forkFound =
  ({ prepare: q, write }: Kit) =>
  (id: string) =>
    write(() => {
      q("UPDATE conversations SET forked=0 WHERE id=?").run(id);
      return done(undefined);
    });

// A chat's title and its going.

/** The person names the chat. */
const renameChat = (kit: Kit) => (id: string, title: string) =>
  toChat(kit, id, (chat) => {
    kit.prepare("UPDATE conversations SET name=?, titled=1 WHERE id=?").run(title, id);
    return done(undefined, { project: chat.project });
  });
/** Titles a chat from its first message, unless it has a title. Answers whether it did. */
const titleChat = (kit: Kit) => (id: string, title: string) =>
  toChat(kit, id, (chat) => {
    const titled =
      kit
        .prepare("UPDATE conversations SET name=?, titled=1 WHERE id=? AND titled=0")
        .run(title, id).changes === 1;
    return done(titled, titled ? { project: chat.project } : undefined);
  });

const deleteChat = (kit: Kit) => (id: string) =>
  toChat(kit, id, (chat) => {
    kit.prepare("DELETE FROM conversations WHERE id=?").run(id);
    return done(undefined, { project: chat.project });
  });

// Where the person keeps it in the rail (`keptSchema`).

/** Projects saw the conversation's agent working: it's back from the archive. */
const workedOn =
  ({ prepare: q, write }: Kit) =>
  (conversation: string) =>
    write(() => {
      const back =
        q("UPDATE conversations SET archived=NULL WHERE id=? AND archived IS NOT NULL").run(
          conversation,
        ).changes === 1;
      const project = back ? rows.conversation(q, conversation)?.project : undefined;
      return done(undefined, project ? { project } : undefined);
    });

const keep =
  ({ prepare: q, write }: Kit) =>
  (item: Railed, as: KeptAs | null, at: number) =>
    write(() => {
      const set =
        as === "pinned"
          ? "pinned=coalesce(pinned,@at), archived=NULL"
          : as === "archived"
            ? "archived=coalesce(archived,@at), pinned=NULL"
            : "pinned=NULL, archived=NULL";
      const chat = chatOf(q, item.id);
      if (!chat) return fail(new ChatNotFound({ id: item.id }));
      q(`UPDATE conversations SET ${set} WHERE id=@id`).run({ id: chat.id, at });
      return done(undefined, { project: chat.project });
    });

export const conversationsOf = (kit: Kit) => ({
  conversation: conversation(kit),
  chat: chat(kit),
  conversationsOf: conversationsOfProject(kit),
  writtenSince: writtenSince(kit),
  untitledChat: untitledChat(kit),
  owner: owner(kit),
  createChat: createChat(kit),
  forkChat: forkChat(kit),
  awaitsFork: awaitsFork(kit),
  forkFound: forkFound(kit),
  renameChat: renameChat(kit),
  titleChat: titleChat(kit),
  deleteChat: deleteChat(kit),
  workedOn: workedOn(kit),
  keep: keep(kit),
});
