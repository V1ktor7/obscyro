import type { Config } from "tailwindcss";
import typography from "@tailwindcss/typography";

/**
 * A Studio colour, read from a CSS variable.
 *
 * The variables hold three numbers ("38 38 38"), not a hex value, so that an
 * opacity suffix (`bg-surface/95`, `border-danger/40`) still works. Their
 * values are in `app/globals.css`, on `:root`: one theme for the Studio and the
 * public pages.
 */
const studio = (name: string) => `rgb(var(--s-${name}) / <alpha-value>)`;

/**
 * Brand is three colours, by what is being painted.
 *
 * A filled button is light, and what is written on it is dark
 * (`text-inverse`); a link is a pale blue (it is text on a dark panel); a
 * one-pixel outline is the blue in between. The class name is `brand`
 * everywhere.
 */
const brandText = { brand: { DEFAULT: studio("brand-text"), deep: studio("brand-text-deep") } };
const brandEdge = { brand: { DEFAULT: studio("brand-edge"), deep: studio("brand-text") } };

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./content/**/*.{md,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    container: {
      center: true,
      padding: {
        DEFAULT: "1.5rem",
        sm: "2rem",
        lg: "2.5rem",
      },
      screens: {
        "2xl": "1280px",
      },
    },
    extend: {
      colors: {
        // --- Studio palette -------------------------------------------------
        //
        // Every colour the product paints with has a name here and a value in
        // `app/globals.css`. A screen never writes a hex value: it names a
        // role, and the theme (dark glass) says what that role
        // looks like. The public pages use the same roles.
        ink: {
          DEFAULT: studio("ink"), // headings, primary text
          body: studio("ink-body"),
          muted: studio("ink-muted"),
          faint: studio("ink-faint"), // labels, metadata
          ghost: studio("ink-ghost"), // disabled, inactive dots
        },
        // Text on something filled with `ink`, or with a severity colour.
        inverse: studio("inverse"),
        line: {
          DEFAULT: studio("line"), // panel and card borders
          soft: studio("line-soft"), // dividers inside a panel
          faint: studio("line-faint"), // row separators
          strong: studio("line-strong"), // a border that has to be seen: a field, a handle
        },
        canvas: {
          DEFAULT: studio("canvas"), // the page behind the panels
          raised: studio("canvas-raised"), // inset blocks on a panel
        },
        surface: {
          DEFAULT: studio("surface"), // panels, cards, fields
          hover: studio("surface-hover"), // a row or a quiet button under the pointer
          glass: studio("glass"), // a panel that floats on the map, on the side where a site is read
        },
        brand: {
          DEFAULT: studio("brand"), // a filled button
          deep: studio("brand-deep"), // the same button under the pointer
          soft: studio("brand-soft"), // selected rows, active chips
          line: studio("brand-line"), // the border of something on brand-soft
        },
        // Severity. `ink` variants exist because the mid tone fails contrast on
        // its own soft background.
        ok: { DEFAULT: studio("ok"), soft: studio("ok-soft"), line: studio("ok-line"), ink: studio("ok-ink") },
        warn: { DEFAULT: studio("warn"), soft: studio("warn-soft"), line: studio("warn-line"), ink: studio("warn-ink") },
        danger: { DEFAULT: studio("danger"), soft: studio("danger-soft"), line: studio("danger-line"), ink: studio("danger-ink") },
        // Scenario overlay — deliberately not a severity. It means "you are not
        // looking at reality", which is a different axis from "this is bad".
        scenario: { DEFAULT: studio("scenario"), soft: studio("scenario-soft"), line: studio("scenario-line") },
        // Capacity an option adds. Not a severity either.
        teal: { DEFAULT: studio("teal"), soft: studio("teal-soft") },
        // One of six, given to a type by its name. They mean nothing.
        tint: { 1: studio("tint-1"), 2: studio("tint-2"), 3: studio("tint-3"), 4: studio("tint-4"), 5: studio("tint-5"), 6: studio("tint-6") },

        bg: {
          DEFAULT: "var(--bg-primary)",
          primary: "var(--bg-primary)",
          secondary: "var(--bg-secondary)",
          tertiary: "var(--bg-tertiary)",
        },
        fg: {
          DEFAULT: "var(--text-primary)",
          primary: "var(--text-primary)",
          secondary: "var(--text-secondary)",
        },
        border: {
          DEFAULT: "var(--border-subtle)",
          subtle: "var(--border-subtle)",
        },
        accent: {
          DEFAULT: "var(--accent)",
          fg: "var(--accent-fg)",
        },
        card: "var(--card-bg)",
        code: {
          bg: "var(--code-bg)",
          fg: "var(--code-fg)",
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      // Outfit is a variable face: a weight is picked for how it reads thin on a
      // dark ground, not for its name.
      fontSize: { xs: ["13px", "18px"] },
      fontWeight: { light: "200", normal: "350", medium: "430", semibold: "500", bold: "600" },
      letterSpacing: {
        "widest-x": "0.2em",
        "widest-xx": "0.3em",
      },
      boxShadow: {
        "accent-soft": "0 12px 24px -16px rgba(17,17,17,0.20)",
        "code": "0 24px 64px -24px rgba(0,0,0,0.5)",
      },
      textColor: brandText,
      placeholderColor: brandText,
      textDecorationColor: brandEdge,
      borderColor: brandEdge,
      ringColor: brandEdge,
      outlineColor: brandEdge,
      accentColor: brandEdge,
      fill: brandEdge,
      stroke: brandEdge,
      // A fill that carries white text: the pale purple of `scenario` cannot.
      backgroundColor: { scenario: { DEFAULT: studio("scenario-fill") } },
      // Corners are round. Each radius reads a variable the theme sets
      // (Tailwind's own value is only the fallback).
      borderRadius: {
        sm: "var(--radius-sm, 0.125rem)",
        DEFAULT: "var(--radius, 0.25rem)",
        md: "var(--radius-md, 0.375rem)",
        lg: "var(--radius-lg, 0.5rem)",
        xl: "var(--radius-xl, 0.875rem)",
        "2xl": "var(--radius-2xl, 1rem)",
        "3xl": "var(--radius-3xl, 1.5rem)",
      },
      keyframes: {
        "fade-in": {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        scan: {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(100%)" },
        },
        // The two rings of the mark, crossing while the Data page reads.
        ring: { "0%, 100%": { transform: "translateX(0)" }, "50%": { transform: "translateX(10px)" } },
      },
      animation: {
        "fade-in": "fade-in 0.4s ease-out both",
        scan: "scan 3s linear infinite",
        "ring-a": "ring 1.5s ease-in-out infinite",
        "ring-b": "ring 1.5s ease-in-out -0.75s infinite",
      },
      typography: ({ theme }: { theme: (path: string) => string }) => ({
        DEFAULT: {
          css: {
            "--tw-prose-body": "var(--text-primary)",
            "--tw-prose-headings": "var(--text-primary)",
            "--tw-prose-lead": "var(--text-secondary)",
            "--tw-prose-links": "var(--text-primary)",
            "--tw-prose-bold": "var(--text-primary)",
            "--tw-prose-counters": "var(--text-secondary)",
            "--tw-prose-bullets": "var(--text-secondary)",
            "--tw-prose-hr": "var(--border-subtle)",
            "--tw-prose-quotes": "var(--text-primary)",
            "--tw-prose-quote-borders": "var(--border-subtle)",
            "--tw-prose-captions": "var(--text-secondary)",
            "--tw-prose-code": "var(--text-primary)",
            "--tw-prose-pre-code": "var(--code-fg)",
            "--tw-prose-pre-bg": "var(--code-bg)",
            "--tw-prose-th-borders": "var(--border-subtle)",
            "--tw-prose-td-borders": "var(--border-subtle)",
            "--tw-prose-invert-body": "var(--text-primary)",
            "--tw-prose-invert-headings": "var(--text-primary)",
            "--tw-prose-invert-links": "var(--text-primary)",
            "--tw-prose-invert-bold": "var(--text-primary)",
            "--tw-prose-invert-hr": "var(--border-subtle)",
            "--tw-prose-invert-th-borders": "var(--border-subtle)",
            "--tw-prose-invert-td-borders": "var(--border-subtle)",
            maxWidth: "none",
            a: {
              textDecoration: "underline",
              textDecorationColor: "var(--border-subtle)",
              textUnderlineOffset: "3px",
              fontWeight: "500",
              "&:hover": {
                textDecorationColor: "var(--text-primary)",
              },
            },
            "h1, h2, h3, h4": {
              letterSpacing: "-0.015em",
              scrollMarginTop: "6rem",
            },
            "code::before": { content: "none" },
            "code::after": { content: "none" },
            code: {
              fontWeight: "500",
              padding: "0.15em 0.4em",
              borderRadius: "0.35rem",
              backgroundColor: "var(--bg-tertiary)",
              border: "1px solid var(--border-subtle)",
              fontSize: "0.85em",
            },
            pre: {
              border: "1px solid rgba(255,255,255,0.05)",
              borderRadius: "0.75rem",
              padding: "1rem 1.25rem",
            },
            "pre code": {
              backgroundColor: "transparent",
              border: "none",
              padding: "0",
              fontSize: "0.85em",
              fontWeight: "400",
            },
            table: {
              fontSize: "0.9rem",
            },
            "thead th": {
              fontFamily: "var(--font-mono)",
              fontSize: "0.7rem",
              textTransform: "uppercase",
              letterSpacing: "0.15em",
              color: "var(--text-secondary)",
              fontWeight: "600",
            },
          },
        },
      }),
    },
  },
  plugins: [typography],
};

export default config;
