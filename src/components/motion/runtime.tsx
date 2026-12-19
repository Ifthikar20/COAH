"use client";

import { useEffect } from "react";
import "lenis/dist/lenis.css";
import { startMotion } from "./engine";

/**
 * The one client component of the motion system. It renders nothing; it starts
 * the runtime in engine.ts after hydration and stops it again on unmount.
 * Use <MotionRuntime> from ./index, not this, in the layout.
 */
export function MotionClient({ smoothScroll }: { smoothScroll: boolean }) {
  useEffect(() => startMotion({ smoothScroll }), [smoothScroll]);
  return null;
}
