import { Icon, IconFrame } from "@matter/ui";

export const PlusIcon = ({ size = 14 }: { size?: 12 | 14 }) => (
  <Icon name="add" className={`projects-glyph projects-glyph-${size}`} />
);
export const FolderIcon = ({ size = 14 }: { size?: 12 | 14 }) => (
  <Icon name="folder" className={`projects-glyph projects-glyph-${size}`} />
);
export const NewProjectIcon = () => (
  <Icon name="folderAdd" className="projects-glyph projects-glyph-14" />
);
export const NewChatIcon = () => <Icon name="edit" className="projects-glyph projects-glyph-14" />;
export const FileIcon = () => <Icon name="read" className="projects-glyph projects-glyph-14" />;
export const LinkIcon = () => <Icon name="link" className="projects-glyph projects-glyph-14" />;
export const CloseIcon = () => <Icon name="close" className="projects-glyph projects-glyph-12" />;
export const MoreIcon = () => <Icon name="more" className="projects-glyph projects-glyph-14" />;
export const PencilIcon = ({ size = 12 }: { size?: 12 | 14 }) => (
  <Icon name="pencil" className={`projects-glyph projects-glyph-${size}`} />
);
export const ChevronIcon = ({ open }: { open: boolean }) => (
  <Icon name={open ? "chevronDown" : "chevronRight"} className="projects-glyph projects-glyph-12" />
);
export const PinIcon = () => (
  <IconFrame className="projects-glyph projects-glyph-12">
    <path d="M12 17v5" />
    <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
  </IconFrame>
);
