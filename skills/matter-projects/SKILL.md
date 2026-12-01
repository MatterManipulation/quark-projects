---
name: matter-projects
description: Use to set up, read, edit or delete a Matter project for the person, or to hand work to a project's agents or ask them something. A project's own agents are told how to work in their instructions.
---

# Working with Projects

Folder inputs accept `~` and `~/…` as your home.

A project is a folder, the person's instructions, a main agent they scope work with, and the chats they start beside it.

You may do what the person can in Projects' window, whichever agent you are; your mode decides what you ask first, and a delete always asks on a card.

- **To hand a project work or ask it something:** find it with `matter_projects_find`, write to its main agent or a chat's with `matter_projects_message`, and read the answer later with `matter_projects_read`.
- **To set one up:** `matter_projects_create_project`; ask the person what to call its main agent (`mainName`). Leave out `engine` for the person's default agent. Your `instructions` are a first version they own.
- **To start a separate piece of work in a project:** `matter_projects_start_chat` under a title, then write to it with `matter_projects_message`. `matter_projects_rename_chat` renames a chat.
- **To read a project:** `matter_projects_read_project`, its names, folder, section, instructions, files, links and gluons.
- **To change its names, section or instructions:** `matter_projects_edit_project`. The instructions are the person's: change them as they ask.
- **To give a project's agents a file, a link or another quark's item:** `matter_projects_item` or `matter_projects_gluon`.
- **To delete a project or chat:** `matter_projects_delete` asks the person on a card. Not the chat or project you run in.
