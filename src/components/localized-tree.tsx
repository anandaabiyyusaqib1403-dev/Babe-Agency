"use client";

import { Children, cloneElement, isValidElement } from "react";
import type { ReactNode } from "react";
import { translate, type Locale } from "@/lib/locale";

const translatableAttributes = ["aria-label", "title", "placeholder", "alt", "aria-description"] as const;

function localizeNode(node: ReactNode, locale: Locale): ReactNode {
  if (typeof node === "string") {
    const text = node.trim();
    if (!text) return node;
    const leading = node.slice(0, node.indexOf(text));
    const trailing = node.slice(node.indexOf(text) + text.length);
    return `${leading}${translate(locale, text)}${trailing}`;
  }
  if (Array.isArray(node)) return Children.map(node, child => localizeNode(child, locale));
  if (!isValidElement<{ children?: ReactNode; [key: string]: unknown }>(node)) return node;

  const props = { ...node.props };
  if ("children" in props) props.children = localizeNode(props.children, locale);
  for (const attribute of translatableAttributes) {
    const value = props[attribute];
    if (typeof value === "string") props[attribute] = translate(locale, value);
  }
  return cloneElement(node, props);
}

export function LocalizedTree({ locale, children }: { locale: Locale; children: ReactNode }) {
  return localizeNode(children, locale);
}
