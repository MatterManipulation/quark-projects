<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/icon-dark.svg">
    <img src=".github/readme/icon-light.svg" width="72" height="72" alt="">
  </picture>
</p>

<h1 align="center">Projects</h1>

<p align="center">
  Keep work in a project with its folder, instructions, main agent and chats.<br>
  A quark for <a href="https://mattermanipulation.com">Matter</a>: get it in Matter’s <b>Marketplace</b>.
</p>

<p align="center">
  <img src=".github/readme/projects.png" alt="Projects open on Flight 9 readiness under Propulsion with pinned chat Telemetry brief, a readiness summary in the center, and Folder, Instructions, Files and links, and Gluons in the right panel">
</p>

Give ongoing work a folder, instructions and an agent of its own. Start a fresh chat in it without losing the project's context.

## Organize work in projects

Choose an agent in Matter and a folder for the project's work; the main agent stays with the project for its lifetime. Drag projects into order, and group them under sidebar sections. The open project's rail shows pinned chats in the order pinned, then other chats newest first. **Archived** holds chats you archived, latest first.

Open a project's, chat's, section's or folder's actions with its options button, a right click, or Menu or Shift+F10 while it is focused. **Move to section** opens the sections beside the menu; **New section…** asks for a name. Project and chat rows stay in place as their buttons appear.

## Create and edit a project

Give a new project a folder and instructions. Agents may name a folder with `~/…`, starting at your home. Choose its agent; the main conversation uses that agent's name until you change it in **Edit project**. That dialog also changes the project's name and optional sidebar section.

![New project dialog open over Projects with fields for Folder, Name set to Range weather watch, Agent set to Your default, Section set to Launch day, and wind-shear instructions](screenshots/4-new-project.png)

## Start a chat and keep references in reach

Use **+** beside a project for a new chat: a conversation with an agent of its own, on the main agent's engine. While the project has a chat you haven't written in, **+** opens that one instead. Its title comes from your first line, up to 64 characters, until you rename it. Start another chat for a separate piece of work; an agent that starts a chat names it as it starts it.

A project's, a chat's and a section's **⋯** menu has **Rename project…**, **Rename chat…** or **Rename section…**, to type a name, and **Generate name**, which names it with your Quick answers model (Settings → Agent): a chat from what you asked and its latest answer, a project from its folder, instructions and main conversation, a section from its projects.

Project instructions reach every agent in the project. Add files and web links as references, or add a gluon: a live item another quark offers. These references tell agents where to look.

![Telemetry brief chat inside Flight 9 readiness showing the agent's Stage II telemetry draft checked against telemetry-spec.md, with instructions, files, links and a gluon listed on the right](screenshots/2-project-instructions.png)

## Find across projects and chats

Search with **Find** at the top of the sidebar to look across every project and conversation, with matching lines shown under each result.

![Find searching for ROCK-114 in Projects, matching both the Telemetry brief chat with ROCK-114 highlighted and the Flight 9 readiness main conversation](screenshots/3-find.png)

## Hold a project beside other work

A project held in a conversation or on a Draw board shows its main agent's latest answer, and **Open beside** puts its conversation next to yours.

![A Draw board titled Thursday 14:00 go/no-go holding Flight 9 readiness as a live tile showing Claude's readiness summary, connected by a readiness arrow to Sign off Flight 9 and a sticky note](screenshots/5-held-on-a-board.png)

## What your agents can do

Any agent can do most of what you can here: Matter's, one in a Code thread, a project's own, or one outside Matter. Pinning and archiving chats, ordering projects, renaming and moving sections, and **Generate name** stay in the window. No agent writes to its own conversation or deletes the chat or project it is in.

- Read any project's conversations and write to its agents.
- Create a project on an available engine, or your default when none is named. An unavailable engine is refused before anything is created.
- Start a chat in a project on its main agent's engine and rename a chat.
- Change a project's names, section, instructions, files, links and gluons. Whether it asks you first is its mode's choice, the same as for any change it makes in Matter.
- Ask to delete a project or chat. Matter shows a card saying which agent asks, that the project's files stay, and what work deletion stops; you decide there.

A message from an agent shows who wrote it, named by Matter, such as `The "Code" quark's agent "Fix the login" via Projects`. One from a project's agent ends with where to answer it. After 100 messages in a row from agents or other quarks, further automatic messages wait; write a message or press **Continue** to let them through.

## After a restart

An interrupted turn less than a day old can resume once. Pending messages are sent. Recent, unarchived main conversations and chats open again. Older conversations open when you visit them or they receive a message.
