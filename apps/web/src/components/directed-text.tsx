import { Fragment, type ReactNode } from "react";

import {
  directionOf,
  type InlinePiece,
  paragraphsOf,
  segmentsOf,
  type TextDirection,
} from "@/lib/text-direction";

/** One text inside a container that reads `dir`, its expressions held in their written order. */
function Segments({ text, dir }: { text: string; dir: TextDirection["dir"] }) {
  return segmentsOf(text, dir).map((segment, index) =>
    segment.isolated ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one text never reorder
      <bdo key={index} dir="ltr">
        {segment.text}
      </bdo>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one text never reorder
      <Fragment key={index}>{segment.text}</Fragment>
    ),
  );
}

/**
 * Paragraphs that each read the way their own letters ask for, with their line
 * breaks. Spans, not paragraphs: question text also sits in legends and labels.
 */
export function DirectedParagraphs({
  pieces,
  renderFormula,
}: {
  pieces: readonly InlinePiece[];
  renderFormula: (latex: string) => ReactNode;
}) {
  return paragraphsOf(pieces).map(({ direction, pieces: inline }, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs of one text never reorder
    <span key={index} className="directed-text" {...direction}>
      {inline.map((piece, position) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one paragraph never reorder
        <Fragment key={position}>
          {piece.type === "math" ? (
            renderFormula(piece.latex)
          ) : (
            <Segments text={piece.text} dir={direction?.dir ?? "rtl"} />
          )}
        </Fragment>
      ))}
    </span>
  ));
}

/** Plain text in its own paragraphs: a chat message or a written explanation. */
export function DirectedText({ text }: { text: string }) {
  return <DirectedParagraphs pieces={[{ type: "text", text }]} renderFormula={(latex) => latex} />;
}

/** Plain text that continues a line, such as the tip after its label. */
export function DirectedPhrase({ text }: { text: string }) {
  const direction = directionOf(text);
  return (
    <bdi {...direction}>
      <Segments text={text} dir={direction.dir} />
    </bdi>
  );
}
