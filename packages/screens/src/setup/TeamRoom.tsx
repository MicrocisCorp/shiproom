// An illustrated review, independent of the user's project and provider sessions.
import "@fontsource/patrick-hand/latin-400.css";
import { useEffect, useRef } from "react";

const cast = [
  { role: "Engineer", skin: "#78c6ae", coat: "#38776d", shade: "#355653" },
  { role: "QA reviewer", skin: "#c5a4dd", coat: "#8666a2", shade: "#534158" },
  { role: "Project lead", skin: "#efbd78", coat: "#c3804c", shade: "#725139" },
];

// Each home mark places the character’s hands over its own keyboard.
const home = [65, 167, 269];
const scenes = [
  { who: 0, line: "See what I found…", marks: home },
  { who: 1, approach: "Let me see...", line: "The old results are back.", marks: [home[0], 95, home[2]] },
  { who: 2, line: "Hmm, that’s not right.", marks: [home[0], 95, 121] },
  { who: 0, line: "Ah! The old reply came in late.", marks: home },
  { who: 1, line: "Tried the fix. Looks good!", marks: home },
  { who: 2, line: "Nice catch. Ship it!", marks: [75, 101, 127] },
];
const duration = 4800;
const ink = "#283c42";
const smooth = (t: number) => t * t * (3 - 2 * t);
type Pen = CanvasRenderingContext2D;

function oval(c: Pen, x: number, y: number, rx: number, ry: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  c.fill();
}
function stroke(c: Pen, color: string, width: number, ...points: number[]) {
  c.beginPath();
  c.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.lineJoin = c.lineCap = "round";
  c.stroke();
}
function tile(c: Pen, x: number, y: number, w: number, h: number, r: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
}

function desk(c: Pen, x: number, codeTime: number) {
  stroke(c, "#647575", 2.3, x + 3, 115, x + 1, 139);
  stroke(c, "#647575", 2.3, x + 38, 115, x + 40, 139);
  tile(c, x, 112, 42, 3.5, 1.5, "#bd997b");
  tile(c, x + 5, 92, 23, 15, 2, "#536666");
  tile(c, x + 7, 94, 19, 10.5, 1, "#243b40");
  for (let k = 0; k < 3; k++) {
    const width = k === 2 ? 2 + (codeTime % 1200) / 120 : 12 - k * 3;
    tile(c, x + 9, 96 + k * 2.7, width, 1, .5, k === 1 ? "#ecbe8a" : "#a2d2c1");
  }
  stroke(c, "#657779", 1.8, x + 16, 107, x + 16, 111);
  tile(c, x + 25, 110, 14, 1.8, .8, "#87948e");
}

function actor(c: Pen, id: number, x: number, face: number, stride: number, walking: number,
  scene: number, time: number, phase: number, typing: boolean) {
  const p = cast[id];
  const highFive = scene === 5 ? smooth(Math.min(1, Math.max(0, (phase - 1300) / 450))) : 0;
  const bounce = walking * Math.abs(Math.cos(stride)) * 1.1 + highFive * Math.max(0, Math.sin((phase - 1650) / 190)) * (phase < 2250 ? 2 : 0);
  oval(c, x, 143, 10, 1.6, "rgba(119,144,133,.23)");
  c.save();
  c.translate(x, 141);
  c.scale(face, 1);
  const swing = Math.sin(stride) * walking;
  for (const side of [-1, 1]) {
    const foot = side * (4 + swing * 5);
    const lift = Math.max(0, side * Math.cos(stride)) * walking * 3;
    stroke(c, p.shade, 3.3, side * 3, -13 - bounce, side * 3 + 1 + side * swing * 2, -7, foot, -1.5 - lift);
    stroke(c, "#647372", 3, foot - 1, -1 - lift, foot + 2, -1 - lift);
  }
  c.translate(0, -bounce + Math.sin(time / 640 + id) * .35);
  c.rotate(typing ? .065 : swing * .025);
  tile(c, -7, -25, 15, 14, 5, p.coat);
  stroke(c, "#e2ddbb", 1, -3, -23, 0, -21, 4, -23);
  const headY = -32 + (typing ? Math.sin(time / 150) * .45 : 0);
  c.save();
  c.translate(0, headY);
  c.rotate(scene === 2 && id === 2 ? -.16 : 0);
  if (id === 0) {
    stroke(c, p.skin, 2, -3, -5, -5, -12, -8, -13);
    oval(c, -8, -13, 2.1, 2.1, "#f3c775");
    oval(c, 0, 0, 9.2, 8, p.skin);
  } else if (id === 1) {
    oval(c, -7, 1, 3, 4, p.skin);
    oval(c, 1, -1, 8, 10, p.skin);
  } else {
    oval(c, -8, -3, 5, 2.8, p.skin);
    oval(c, 8, -3, 5, 2.8, p.skin);
    oval(c, 0, 0, 9, 7, p.skin);
    for (const dx of [-4, 0, 4]) oval(c, dx, -6, 2.4, 3.5, "#df9c60");
  }
  const blink = time % (3100 + id * 200) < 120;
  for (const eye of id === 1 ? [2] : [-2, 5]) {
    const size = id === 1 ? 4.7 : 2.6;
    oval(c, eye, -1, size, blink ? .6 : size, "#fff5df");
    if (!blink) oval(c, eye + 1, -.7, size * .48, size * .65, ink);
  }
  c.beginPath(); c.moveTo(1, 4); c.quadraticCurveTo(4, highFive ? 8 : 5.8, 6, 3.5);
  c.strokeStyle = ink; c.lineWidth = 1; c.stroke();
  c.restore();
  for (const side of [-1, 1]) {
    let handX = side * 8 - swing * side * 4;
    let handY = -13;
    let elbowX = side * 8;
    if (typing) {
      handX = 11 + side * 2;
      handY = -30 + 1.3 * Math.sin(time / (75 + id * 10) + side * 1.4);
      elbowX = side < 0 ? 0 : 7;
    } else if (highFive) {
      handX += side * 5 * highFive;
      handY -= 20 * highFive;
      elbowX += side * 3;
    } else if (scenes[scene].who === id && side === 1 && walking < .05) {
      handX = 12; handY = -24 + Math.sin(time / 300) * 1.7;
    }
    stroke(c, p.coat, 3.8, side * 5, -22, elbowX, typing ? -22 : -18);
    stroke(c, p.skin, 2.9, elbowX, typing ? -22 : -18, handX, handY);
    oval(c, handX, handY, 1.9, 2.1, p.skin);
  }
  c.restore();
}

export function TeamRoom() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    const speech = bubble.current;
    if (!c || !speech) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0, time = 0, last = 0;
    function paint(now: number) {
      if (!c || !speech) return;
      if (last && !motion.matches) time += Math.max(0, Math.min(now - last, 80));
      last = now;
      const index = Math.floor(time / duration) % scenes.length;
      const scene = scenes[index];
      const phase = time % duration;
      const previous = time < duration ? home : scenes[(index + scenes.length - 1) % scenes.length].marks;
      c.setTransform(3, 0, 0, 3, 0, 0);
      c.clearRect(0, 0, 320, 175);
      home.forEach((seat, id) => {
        const screenTime = scene.marks[id] === seat ? time : 0;
        desk(c, seat - 43, screenTime + id * 350);
      });
      scene.marks.forEach((target, id) => {
        const distance = target - previous[id];
        const progress = Math.min(1, phase / (450 + Math.abs(distance) * 13));
        const travel = smooth(progress);
        const x = previous[id] + distance * travel;
        const walking = Math.min(1, Math.abs(distance) / 4) * Math.sin(progress * Math.PI);
        const typing = target === home[id] && Math.abs(x - target) < .25;
        const facing = walking > .12 ? Math.sign(distance) : typing || id === 2 || (id === 1 && index !== 5) ? -1 : 1;
        actor(c, id, x, facing, Math.abs(distance) * travel / 2.8, walking, index, time, phase, typing);
        if (id === scene.who) speech.style.left = (x / 320 * 100) + "%";
      });
      const approachTime = scene.approach ? duration / 2 : 0;
      const message = scene.approach && phase < approachTime ? scene.approach : scene.line;
      if (speech.textContent !== message || speech.dataset.voice !== String(scene.who)) {
        speech.dataset.voice = String(scene.who);
        speech.textContent = message;
        if (!motion.matches) {
          speech.animate(
            [0.84, 1.045, 1].map(size => ({
              transform: `translateX(-50%) rotate(var(--tilt)) scale(${size})`,
            })),
            { duration: 200, easing: "ease-out" },
          );
        }
      }
      if (!motion.matches) frame = requestAnimationFrame(paint);
    }
    function resume() {
      cancelAnimationFrame(frame);
      last = 0;
      if (!document.hidden) paint(performance.now());
    }
    motion.addEventListener("change", resume);
    document.addEventListener("visibilitychange", resume);
    resume();
    return () => {
      cancelAnimationFrame(frame);
      motion.removeEventListener("change", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, []);
  return <figure className="team-room" aria-label="An illustrated code review">
    <div className="team-room-art">
      <canvas width={960} height={525} ref={canvas} role="img" aria-label="Three aliens type at their own computers, leave their desks to review a bug, and meet for a high-five." />
      <div ref={bubble} className="team-room-bubble" aria-hidden="true" />
    </div>
  </figure>;
}
