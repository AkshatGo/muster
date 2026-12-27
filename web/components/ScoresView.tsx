"use client";
export function ScoresView({ active }: { active: boolean }) { return active ? <div className="lead"><h1>Nothing has been measured yet.</h1></div> : null; }
