// The private note's text, on the detail page and in cook mode: line breaks as typed.
export function NoteText({ children }: { children: string }) {
  return <p className="text-base whitespace-pre-wrap text-foreground">{children}</p>
}
