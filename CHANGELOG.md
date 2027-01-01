# Changes

## Unreleased

- On a phone the list has every project with its chats: tap one to open it, or the **+** beside a project to start one. **Find** and **New project** are in the bar at the foot. A row says under its name what it waits for or why it failed.
- On a phone a chat has one title, its own. Its **…**, or holding its row, pins, renames or archives it, and **…** deletes it; a project's works the same way.
- On a phone the panel's button opens the project's own page: its chats, then its files, links and gluons, with **Instructions** (to read, links and all, or **Edit**) and **Copy folder path** in its **…** and **New chat** in the bar.
- On an iPhone **New chat** brings the keyboard, and what you type before the chat is there goes on in its message box.
- On a phone a chat that finishes while you are at the list, or on its project's own page, is marked there until you open it. Deleting the chat or project you are in goes back to the list.
- On a phone a project you make opens at once, Back keeps a **New project** form you have begun, and a computer without projects is listed so you can make its first. Turning a tablet keeps the instructions you are writing.

## 0.15.0

- Agents read what the main agent's name, the instructions, a chat's title and a search mean in each tool, such as that new instructions replace the whole text.
- **Find** draws at most 50 chats by their names, those pinned and then the newest, and says how many there are: with hundreds of chats the first letter no longer stutters.
- Renaming, pinning or starting a chat sends an open window that chat, not every chat of every project again: lighter on a phone or a slow link once there are many.
- Moving a project to another section no longer reads each of its closed chats again.
- **Find** answers the first letters you type several times sooner when there is much to search, and agents' calls to Projects wait less while it looks.
- Agents see which conversations work or need you, and why, as they list projects or read a conversation.
- Deleting a project with many chats takes about a second where it took several, when there are many projects.
- Files dropped together on a project are saved together: opening another project at once no longer loses the ones still waiting.

## 0.14.0

- With Projects on more than one computer, the **+** at a computer's name makes a project there. A computer that can't be reached keeps its projects listed, dimmed. With one computer nothing changes.
- **New project** offers Antigravity, which can't start a new chat from an earlier point. A chat whose agent refused its tools says **Tools refused · Choose another agent**.
- A project’s folder accepts `~/…`, as Code’s does. A missing folder is refused with its expanded path.
- A chat's row says how its agent stands in Matter's words, as T3 Code's threads do: Pending approval, Awaiting input or Needs setup where Needs you was, Paused while what reached it waits for Continue, Connecting, Plan ready, and Waiting, with a still sign and its time, while its agent waits on its own subagents or tasks. A folded section's or archive's dot and a held project's line say the same.
- An agent's project creation refuses an unavailable engine before making a project or main agent. Its approval line names the project once when it shares its main agent's name.

- Agents can start a chat in a project under a title, and rename a chat. An agent creating a project can leave its agent out, as New project's Your default does.

- A project held in a conversation shows only its main agent's latest answer under Matter's card, nothing before there is one. Beside the conversation, it is its main conversation, with its message box.

- Open a project’s, chat’s, section’s or folder’s actions with its options button, a right click, or Menu or Shift+F10 while it is focused. **Move to section** opens the sections beside the menu; **New section…** asks for a name. Project and chat rows stay in place as their buttons appear.

- Keys chosen for New project work while typing in a message box.

- Renaming a project, its main agent or a chat renames its agents everywhere Matter names them at once, closed chats included: another quark's card, the line saying who answered, and what other quarks hear.

- Approval lines keep long file and project names from hiding the change.
- Refusing a different numbered store format leaves its data untouched and adds no files when it was cleanly closed. A nonempty `-wal` is read by SQLite, which may rebuild its `-shm` index.

- Approval lines resolve sections as moves do and list the changed fields when an edit changes several.
- Approval lines name what each changing tool will do before it runs.
- Saved data from another format number is refused without conversion, with its data left as it is. For SQLite, an empty file or an unnumbered database with no schema objects at all starts as a new store. Remove the quark with **Also delete its data** selected, then install it again to start with empty data.

- Any agent can do what you can in Projects: read every project and conversation, change a project's names, section, instructions, files, links and gluons, write to any chat, and ask to delete. Your agent's mode decides what it asks first; a delete always asks on a card. An agent can't delete the chat or project it is in, or write to its own conversation.
- A message from an agent shows who wrote it as Matter names them, with Projects beside it, such as `The "Code" quark's agent "Fix the login" via Projects`. One from a project's agent ends with where to answer it, such as `To answer, write to chat c1.` Another quark writing through Projects is named in quotes, `From the "Code" quark.`, so no title reads as a second writer.
- The delete card reads at a glance: **Delete project “Name”?**, where its files stay, and what work it stops.
- Agents read a project with `matter_projects_read_project`, which never asks; `matter_projects_message` writes to any conversation and replaces `matter_projects_message_main`.
- A project's, a chat's and a section's menu has **Rename project…**, **Rename chat…** or **Rename section…** and **Generate name**, which names it with your Quick answers model. While it reads **Naming…**, a rename of your own wins; when no model can answer, the row says why.
- Threads are gone. Use another chat beside the project’s main conversation for separate work; agents use their own subagents for help.
- Saved Projects data does not carry over this release. Projects refuses an older store and leaves its database untouched.
- Projects keeps its box icon in Matter’s style. **Find**, **New project** and **New chat** share the sidebar’s head; **Add file** and **Add link** sit at their panel heading, and **Gluons** has one heading.
- Chat rows show work and waiting times, unread finishes, and a failure’s dot with its reason and next step on hover; in a narrow sidebar the name keeps its room. Folded projects show their chats’ standing; folded **Archived** marks only chats that need you.
- After a restart, chats used within the last day show their status without being opened.
- **New project** starts on your default agent, the one Matter's own conversation uses; its **Agent** menu sits at its row's end.
- The frame names the project and holds **Edit** and **Delete**. A chat’s title renames it; the project’s folder sits at the top of its panel.
- Files without titles show their file names in the project panel.
