import { assetUrl, type ContentBlock, type RichContent as RichContentData } from "@/lib/api";
import { renderMath } from "@/lib/math";
import { DirectedParagraphs } from "./directed-text";

type InlineBlock = Extract<ContentBlock, { type: "text" | "math" }>;
type MediaBlock = Exclude<ContentBlock, InlineBlock>;

const isInline = (block: ContentBlock): block is InlineBlock =>
  block.type === "text" || block.type === "math";

/** Neighbouring text and formulas are one flow; an image or a recording stands between flows. */
function flowsOf(blocks: readonly ContentBlock[]): (InlineBlock[] | MediaBlock)[] {
  const flows: (InlineBlock[] | MediaBlock)[] = [];
  for (const block of blocks) {
    const open = flows.at(-1);
    if (!isInline(block)) flows.push(block);
    else if (Array.isArray(open)) open.push(block);
    else flows.push([block]);
  }
  return flows;
}

/**
 * Question content is structured blocks, never HTML (API_CONTRACTS.md), so it
 * is rendered as text: nothing an author typed can run as markup in a
 * student's browser. Math is typeset by KaTeX with untrusted-input settings
 * (lib/math.ts), left to right. Images and audio load from the API, which checks
 * the session and serves them with a sandboxing policy. Each text takes the
 * direction its own letters ask for (lib/text-direction.ts).
 */
export function RichContent({ content }: { content: RichContentData }) {
  return (
    <>
      {flowsOf(content.blocks).map((flow, index) =>
        Array.isArray(flow) ? (
          <DirectedParagraphs
            // biome-ignore lint/suspicious/noArrayIndexKey: blocks have no identity and never reorder
            key={index}
            pieces={flow}
            renderFormula={(latex) => <Formula latex={latex} />}
          />
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: blocks have no identity and never reorder
          <Media key={index} block={flow} />
        ),
      )}
    </>
  );
}

function Formula({ latex }: { latex: string }) {
  return (
    <span
      className="math"
      dir="ltr"
      // KaTeX markup with trust off: it escapes all text and allows no links or includes.
      // biome-ignore lint/security/noDangerouslySetInnerHtml: KaTeX output from trust:false rendering (lib/math.ts)
      dangerouslySetInnerHTML={{ __html: renderMath(latex) }}
    />
  );
}

function Media({ block }: { block: MediaBlock }) {
  if (block.type === "image") {
    return (
      // biome-ignore lint/performance/noImgElement: next/image fetches server-side without the session cookie; assets need it
      <img
        className="content-image"
        src={assetUrl(block.assetId)}
        alt={block.alt}
        loading="lazy"
        decoding="async"
      />
    );
  }
  return (
    // A listening passage: the student starts it. No captions: they would read the answer out.
    // biome-ignore lint/a11y/useMediaCaption: a captioned listening test gives the answer away
    <audio className="content-audio" controls preload="metadata" src={assetUrl(block.assetId)}>
      متصفحك لا يشغّل الصوت.
    </audio>
  );
}
