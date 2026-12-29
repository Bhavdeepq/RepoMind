"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Check, Copy } from "lucide-react";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type HTMLMotionProps,
} from "motion/react";

const KEYCAP_SPRING = { type: "spring" as const, stiffness: 580, damping: 32 };
const BRACKET_SPRING = { type: "spring" as const, stiffness: 500, damping: 30 };
const CARD_SPRING = { type: "spring" as const, stiffness: 420, damping: 28 };

type KeycapBaseProps = {
  children: ReactNode;
  indexTag?: string;
  variant?: "accent" | "ink" | "surface";
  className?: string;
};

export function KeycapButton({
  children,
  indexTag,
  variant = "accent",
  className = "",
  disabled,
  ...props
}: KeycapBaseProps & Omit<HTMLMotionProps<"button">, "children">) {
  const reduced = useReducedMotion();
  return (
    <motion.button
      className={`swiss-keycap swiss-keycap--${variant} ${className}`.trim()}
      disabled={disabled}
      whileHover={reduced || disabled ? undefined : { y: -2 }}
      whileTap={reduced || disabled ? undefined : { y: 2 }}
      transition={KEYCAP_SPRING}
      {...props}
    >
      {indexTag && <span className="swiss-index">{indexTag}</span>}
      {children}
    </motion.button>
  );
}

export function KeycapAnchor({
  children,
  indexTag,
  variant = "accent",
  className = "",
  ...props
}: KeycapBaseProps & Omit<HTMLMotionProps<"a">, "children">) {
  const reduced = useReducedMotion();
  return (
    <motion.a
      className={`swiss-keycap swiss-keycap--${variant} ${className}`.trim()}
      whileHover={reduced ? undefined : { y: -2 }}
      whileTap={reduced ? undefined : { y: 2 }}
      transition={KEYCAP_SPRING}
      {...props}
    >
      {indexTag && <span className="swiss-index">{indexTag}</span>}
      {children}
    </motion.a>
  );
}

export function KeycapLink({
  href,
  children,
  indexTag,
  variant = "surface",
  className = "",
}: KeycapBaseProps & { href: string }) {
  const reduced = useReducedMotion();
  return (
    <motion.span
      className="inline-flex"
      whileHover={reduced ? undefined : { y: -2 }}
      whileTap={reduced ? undefined : { y: 2 }}
      transition={KEYCAP_SPRING}
    >
      <Link
        href={href}
        className={`swiss-keycap swiss-keycap--${variant} ${className}`.trim()}
      >
        {indexTag && <span className="swiss-index">{indexTag}</span>}
        {children}
      </Link>
    </motion.span>
  );
}

export function BracketButton({
  children,
  className = "",
  onClick,
  type = "button",
  disabled,
  ariaLabel,
}: {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  type?: "button" | "submit" | "reset";
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.button
      type={type}
      disabled={disabled}
      aria-label={ariaLabel}
      onClick={onClick}
      className={`swiss-bracket ${className}`.trim()}
      initial="rest"
      whileHover={reduced || disabled ? undefined : "hover"}
      whileTap={reduced || disabled ? undefined : "tap"}
    >
      <motion.span
        aria-hidden="true"
        className="swiss-bracket-mark"
        variants={{
          rest: { x: 0 },
          hover: { x: -4 },
          tap: { x: -1 },
        }}
        transition={BRACKET_SPRING}
      >
        [
      </motion.span>
      <span className="swiss-bracket-label">{children}</span>
      <motion.span
        aria-hidden="true"
        className="swiss-bracket-mark"
        variants={{
          rest: { x: 0 },
          hover: { x: 4 },
          tap: { x: 1 },
        }}
        transition={BRACKET_SPRING}
      >
        ]
      </motion.span>
    </motion.button>
  );
}

export function SwissReveal({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const reduced = useReducedMotion();
  if (reduced) {
    return <div className={className}>{children}</div>;
  }
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.42, delay, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

export function SwissCard({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const reduced = useReducedMotion();
  if (reduced) {
    return <div className={className}>{children}</div>;
  }
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ y: -3 }}
      transition={{ ...CARD_SPRING, delay }}
    >
      {children}
    </motion.div>
  );
}

export function SwissLogoMark({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <motion.span
      className="logo-mark"
      whileHover={reduced ? undefined : { rotate: -8, scale: 1.08 }}
      whileTap={reduced ? undefined : { rotate: 0, scale: 0.94 }}
      transition={KEYCAP_SPRING}
    >
      {children}
    </motion.span>
  );
}

export function ThemeIconSwap({
  dark,
  sun,
  moon,
}: {
  dark: boolean;
  sun: ReactNode;
  moon: ReactNode;
}) {
  const reduced = useReducedMotion();
  if (reduced) return <>{dark ? sun : moon}</>;
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={dark ? "sun" : "moon"}
        className="inline-flex"
        initial={{ opacity: 0, rotate: -65, scale: 0.65 }}
        animate={{ opacity: 1, rotate: 0, scale: 1 }}
        exit={{ opacity: 0, rotate: 65, scale: 0.65 }}
        transition={{ duration: 0.16, ease: "easeOut" }}
      >
        {dark ? sun : moon}
      </motion.span>
    </AnimatePresence>
  );
}

export function CopyButton({
  text,
  label = "Copy",
  className = "",
}: {
  text: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const reduced = useReducedMotion();
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };
  return (
    <motion.button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? "Copied" : label}
      className={`swiss-copy-btn ${copied ? "copied" : ""} ${className}`.trim()}
      whileTap={reduced ? undefined : { scale: 0.94 }}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={copied ? "check" : "copy"}
          className="inline-flex items-center gap-1.5"
          initial={reduced ? undefined : { opacity: 0, y: 4 }}
          animate={reduced ? undefined : { opacity: 1, y: 0 }}
          exit={reduced ? undefined : { opacity: 0, y: -4 }}
          transition={{ duration: 0.14 }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? "Copied" : label}
        </motion.span>
      </AnimatePresence>
    </motion.button>
  );
}

export function AnimatedNumber({ value }: { value: number }) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(value);
  useEffect(() => {
    if (reduced) {
      setDisplay(value);
      return;
    }
    const start = display;
    const diff = value - start;
    if (diff === 0) return;
    let frame = 0;
    const t0 = performance.now();
    const duration = 420;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(start + diff * eased));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, reduced]);
  return <>{display}</>;
}

import { useScroll, useSpring } from "motion/react";

export function ScrollProgressRule() {
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 260,
    damping: 30,
    restDelta: 0.001,
  });
  if (reduced) return null;
  return (
    <motion.div
      aria-hidden="true"
      className="swiss-scroll-rule"
      style={{ scaleX }}
    />
  );
}
