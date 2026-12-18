import { Fragment, type ReactNode } from "react";
import { formatEventDescriptionReference, parseEventDescription, parseEventDescriptionInline, type EventDescriptionInline } from "@smart-church/contracts";

function inline(nodes: EventDescriptionInline[]): ReactNode[] {
  return nodes.map((node, index) => {
    if (node.type === "text") return node.value;
    if (node.type === "reference") return formatEventDescriptionReference(node.reference);
    const children = inline(node.children);
    if (node.type === "strong") return <strong key={index}>{children}</strong>;
    if (node.type === "emphasis") return <em key={index}>{children}</em>;
    if (node.type === "strike") return <del key={index}>{children}</del>;
    if (node.type === "link" && node.href) return <a key={index} href={node.href} target="_blank" rel="noopener noreferrer">{children}</a>;
    return <Fragment key={index}>{children}</Fragment>;
  });
}

/** Documents use the existing safe inline parser without resolving embedded application references. */
export function LegalMarkdown({ text }: { text: string }) {
  const result: ReactNode[] = [];
  let lines: string[] = [];

  function appendBlocks() {
    const blocks = parseEventDescription(lines.join("\n"), parseEventDescriptionInline);
    for (const block of blocks) {
      const key = result.length;
      if (block.type === "paragraph") {
        result.push(<p key={key}>{block.lines.map((line, index) =>
          <Fragment key={index}>{index > 0 && <br />}{inline(line)}</Fragment>)}</p>);
      } else {
        const items = block.items.map((item, index) => <li key={index}>{inline(item)}</li>);
        result.push(block.ordered ? <ol key={key} start={block.start}>{items}</ol> : <ul key={key}>{items}</ul>);
      }
    }
    lines = [];
  }

  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    if (!heading) {
      lines.push(line);
      continue;
    }
    appendBlocks();
    const Heading = (["h2", "h3", "h4", "h5"] as const)[heading[1].length - 1]!;
    result.push(<Heading key={result.length}>{inline(parseEventDescriptionInline(heading[2]))}</Heading>);
  }
  appendBlocks();
  return <div className="legal-markdown" data-no-translate>{result}</div>;
}
