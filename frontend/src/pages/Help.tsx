import { ShortcutsTable } from '../components/Shortcuts';

const sections: { id: string; title: string; body: string[] }[] = [
  {
    id: 'around',
    title: 'Finding your way around',
    body: [
      'Home shows quick buttons, the files you opened lately and your starred items.',
      'My drive holds your own folders and files. Shared with me lists what others shared with you. Recent, Starred and Trash are on the left too.',
      'Search files and commands sits at the top. Press / or Ctrl K, type a few letters, and pick a file, a folder or a command with the arrow keys and Enter.',
      'Switch between List and Grid at the top right of a list. Drive remembers your choice. The Filter box narrows the list you are looking at.',
      'On a phone, use the tabs at the bottom and the round + button.',
    ],
  },
  {
    id: 'upload',
    title: 'Uploading and creating',
    body: [
      'Click New, then New folder, Upload files or Link to a web page. New items go into the folder you are in, or My drive.',
      'You can also drop files onto any folder you may edit. The tray at the bottom right shows progress, with Cancel and Retry.',
    ],
  },
  {
    id: 'select',
    title: 'Working with several items',
    body: [
      'Tick the box in front of items (or Ctrl-click, or Shift-click for a range). A bar appears with Download, Share, Move and Trash for all of them.',
      'Downloading several items, or a folder, gives you one zip file.',
    ],
  },
  {
    id: 'open',
    title: 'Opening files',
    body: [
      'Click a file to open it in the browser. Images, PDFs, video, audio and text files show right there; ← and → move to the next file.',
      'Details (the i in the ••• menu) shows type, owner, your access, location, dates, size and who has access.',
      'Copy link gives an address for the file or folder. It works only for people who have access.',
    ],
  },
  {
    id: 'share',
    title: 'Sharing',
    body: [
      'Only the owner shares. Open ••• › Share, type a name or phone number, choose Can view or Can edit.',
      'Sharing a folder shares everything inside it. Editors can add, rename, move and trash; viewers can only open and download.',
      'Colleagues must have signed in to Drive once (or been added by an admin) before you can share with them.',
    ],
  },
  {
    id: 'trash',
    title: 'Trash',
    body: [
      'Move to trash takes an item (and everything in a folder) out of view. The owner can restore it from Trash.',
      'Items are deleted for good after 30 days, or straight away with Delete forever or Empty trash.',
    ],
  },
];

export function Help() {
  return (
    <div className="mx-auto flex max-w-5xl gap-10 px-3 py-6 sm:px-6">
      <nav className="sticky top-6 hidden w-48 shrink-0 self-start text-[13px] md:block" aria-label="On this page">
        <p className="mb-2 text-[12px] font-medium text-muted-foreground">On this page</p>
        {[...sections, { id: 'keys', title: 'Keyboard shortcuts' }].map((s) => (
          <a key={s.id} href={`#${s.id}`} className="block rounded px-2 py-1 text-muted-foreground hover:bg-hover hover:text-ink">
            {s.title}
          </a>
        ))}
      </nav>
      <article className="min-w-0 flex-1">
        <h1 className="mb-6 text-[24px] leading-tight font-semibold">Using Drive</h1>
        {sections.map((s) => (
          <section key={s.id} id={s.id} className="mb-8 scroll-mt-6">
            <h2 className="mb-2 text-[16px] font-medium">{s.title}</h2>
            {s.body.map((p, i) => (
              <p key={i} className="mb-2 max-w-prose text-[14px] leading-relaxed text-muted-foreground">
                {p}
              </p>
            ))}
          </section>
        ))}
        <section id="keys" className="mb-8 scroll-mt-6">
          <h2 className="mb-2 text-[16px] font-medium">Keyboard shortcuts</h2>
          <div className="max-w-xl">
            <ShortcutsTable />
          </div>
        </section>
      </article>
    </div>
  );
}
