"use client";

import { useEffect, useState } from "react";

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "BA";
}

export function MemberAvatar({ name, memberId, className = "" }: { name: string; memberId?: string; className?: string }) {
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const refresh = () => { setLoaded(false); setFailed(false); setRevision(value => value + 1); };
    window.addEventListener("babe-avatar-change", refresh);
    return () => window.removeEventListener("babe-avatar-change", refresh);
  }, []);
  const query = new URLSearchParams({ v: String(revision) });
  if (memberId) query.set("member_id", memberId);
  const source = `/api/profile/avatar?${query.toString()}`;
  return <span className={`babe-member-avatar ${className}`} aria-hidden="true">
    <span>{initials(name)}</span>
    {!failed && <img src={source} alt="" width={40} height={40} hidden={!loaded} onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />}
  </span>;
}
