import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OpenLink, Rich } from "./Rich";

const html = (text: string) => renderToStaticMarkup(<Rich text={text} onLink={() => {}} />);
function buttons(markup: string) {
  return Array.from(markup.matchAll(/<button[^>]*>.*?<\/button>/g), ([button]) =>
    Array.from(button.matchAll(/>([^<]+)</g), ([, text]) => text).join("")
  );
}

describe("Rich", () => {
  it("leaves plain text alone", () => {
    expect(html("Nothing to open here.")).toBe("Nothing to open here.");
  });
  it("makes links of files, branches, worktrees, tasks and milestones without any markup", () => {
    expect(buttons(html("See useWordClock.ts on shiproom/2.4-word-highlight for 2.4 in milestone 3, at ~/.shiproom/worktrees/lumen/2.4")))
      .toEqual(["useWordClock.ts", "shiproom/2.4-word-highlight", "2.4", "milestone 3", "~/.shiproom/worktrees/lumen/2.4"]);
  });
  it("keeps dotted filenames and cited line ranges together", () => {
    expect(buttons(html("See runtime.test.ts:3067–3068."))).toEqual(["runtime.test.ts:3067–3068"]);
  });
  it("does not mistake a measurement for a task", () => {
    expect(buttons(html("Opens in 1.2 s, down from 2.4 MB and 3.5 days."))).toEqual([]);
  });
  it("colours a diff stat as git does, and links it to the file it names", () => {
    const out = html("+48 −6 lines in useWordClock.ts");
    expect(out).toContain('<span class="text-ok">+48</span>');
    expect(out).toContain('<span class="text-risk">−6</span>');
    expect(buttons(out)).toEqual(["+48 −6 lines", "useWordClock.ts"]);
  });
  it("marks a failing count and leaves a passing one neutral", () => {
    expect(html("3 failed")).toContain("text-risk");
    expect(html("24 of 24")).not.toContain("text-risk");
  });
  it("draws an explicit link as one button, with nothing clickable nested inside it", () => {
    const out = html("[[Decide 2.4 in load.ts|need:d1]]");
    expect(out.match(/<button/g)).toHaveLength(1);
    expect(out).toContain("text-warn"); // something waiting on the owner reads in the attention colour
  });
  it("resumes formatting immediately after an explicit link containing markup markers", () => {
    const out = html("[[open **plan|need:d1]]**done**");
    expect(buttons(out)).toEqual(["open **plan"]);
    expect(out).toContain('<span class="text-fg">done</span>');
  });
  it("only renders clickable references with an opener", () => {
    const withOpener = renderToStaticMarkup(<OpenLink value={() => {}}><Rich text="2.4" /></OpenLink>);
    expect(buttons(withOpener)).toEqual(["2.4"]);
    expect(buttons(renderToStaticMarkup(<Rich text="2.4" />))).toEqual([]);
  });
});
