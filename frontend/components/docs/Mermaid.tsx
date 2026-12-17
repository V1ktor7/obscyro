"use client";

import { useEffect, useId, useState } from "react";

/**
 * A Mermaid diagram from the documentation, drawn in the theme's colours.
 *
 * The library is large, so it is fetched only when a page that has a diagram
 * is opened. Until it has drawn (and if it cannot), the diagram's source is
 * shown instead: it is written to be read, and a reader is never left with an
 * empty box.
 */
export default function Mermaid({ chart }: { chart: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          // The diagrams are the repository's own, but nothing in one needs a script or a link.
          securityLevel: "strict",
          theme: "base",
          fontFamily: "var(--font-sans), 'Helvetica Neue', Arial, sans-serif",
          themeVariables: {
            darkMode: true,
            fontSize: "13px",
            background: "#141816",
            primaryColor: "#2c322f",
            primaryTextColor: "#f2f5f3",
            primaryBorderColor: "#78807b",
            secondaryColor: "#141816",
            secondaryTextColor: "#f2f5f3",
            secondaryBorderColor: "#454d48",
            tertiaryColor: "#101412",
            tertiaryTextColor: "#f2f5f3",
            tertiaryBorderColor: "#454d48",
            lineColor: "#a3aba6",
            textColor: "#f2f5f3",
            mainBkg: "#2c322f",
            nodeBorder: "#78807b",
            clusterBkg: "#101412",
            clusterBorder: "#454d48",
            edgeLabelBackground: "#141816",
            titleColor: "#f2f5f3",
            actorBkg: "#2c322f",
            actorBorder: "#78807b",
            actorTextColor: "#f2f5f3",
            signalColor: "#c9d0cb",
            signalTextColor: "#f2f5f3",
            labelBoxBkgColor: "#2c322f",
            labelBoxBorderColor: "#78807b",
            labelTextColor: "#f2f5f3",
            noteBkgColor: "#30200e",
            noteBorderColor: "#684418",
            noteTextColor: "#f9c98f",
          },
        });
        const drawn = await mermaid.render(`mermaid-${id}`, chart);
        if (!cancelled) setSvg(drawn.svg);
      } catch {
        // The source stays on screen.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chart, id]);

  if (svg) {
    return (
      <div
        role="img"
        aria-label="Diagram"
        className="not-prose my-6 overflow-x-auto border border-border-subtle bg-bg-secondary p-4 [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full"
        // The SVG is Mermaid's own output, from a diagram written in this repository.
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    );
  }
  return (
    <pre className="not-prose my-6 overflow-x-auto border border-border-subtle bg-bg-secondary p-4 font-mono text-[0.78rem] leading-relaxed text-fg-secondary">
      {chart}
    </pre>
  );
}
