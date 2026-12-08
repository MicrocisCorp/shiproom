import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { blocks, Prose, ProseOpener } from "./Prose";

describe("what a model wrote, as blocks", () => {
  it("reads paragraphs, lists, headings and code", () => {
    expect(blocks("It is a notes app.\nTwo lines.\n\n## What I found\n\n- `src/app.ts` starts it\n- tests in `test/`\n\n1. First\n2. Second\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\nDone.")).toEqual([
      { kind: "p", text: "It is a notes app.\nTwo lines." },
      { kind: "h", text: "What I found" },
      { kind: "list", ordered: false, items: ["`src/app.ts` starts it", "tests in `test/`"] },
      { kind: "list", ordered: true, items: ["First", "Second"] },
      { kind: "code", text: "const a = 1;\n\nconst b = 2;" },
      { kind: "p", text: "Done." },
    ]);
  });

  it("keeps a list together across blank lines and carries an item on", () => {
    expect(blocks("- One\n  more of one\n\n- Two")).toEqual([{ kind: "list", ordered: false, items: ["One more of one", "Two"] }]);
  });

  it("draws an answer that is still being written as far as it has got", () => {
    expect(blocks("Here:\n```js\nconst a")).toEqual([{ kind: "p", text: "Here:" }, { kind: "code", text: "const a" }]);
    expect(blocks("")).toEqual([]);
  });
});

describe("Prose", () => {
  it("draws emphasis and code, and never makes a link or runs markup", () => {
    const html = renderToStaticMarkup(<Prose text={"Read **this** in `a.ts`, see [the docs](https://example.com). <img src=x onerror=alert(1)>"} />);
    expect(html).toContain("<strong");
    expect(html).toContain(">a.ts</code>");
    expect(html).toContain("see the docs.");
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("lets the files and pages a model names be opened, where the app can open them", () => {
    const text = "The check is finished: /Users/me/Desktop/run/left-behind-audit.md. See `src/App.tsx:12`, [the page](https://example.com/a) and `pnpm check`.";
    const plain = renderToStaticMarkup(<Prose text={text} />);
    expect(plain).not.toContain("<button");
    expect(plain).toContain("/Users/me/Desktop/run/left-behind-audit.md.");
    const html = renderToStaticMarkup(<ProseOpener value={async () => "opened"}><Prose text={text} /></ProseOpener>);
    const targets = [...html.matchAll(/title="Open ([^"]+)"/g)].map((m) => m[1]);
    expect(targets).toEqual(["/Users/me/Desktop/run/left-behind-audit.md", "src/App.tsx:12", "https://example.com/a"]);
    expect(html).toContain("left-behind-audit.md</button>."); // the full stop is the sentence's
    expect(html).toContain(">pnpm check</code>"); // a command is not a file
    expect(html).not.toContain("<a ");
  });
});
