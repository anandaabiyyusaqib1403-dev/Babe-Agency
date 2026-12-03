"use client";

import { useEffect, useRef, useState } from "react";
import { savePerformanceAction } from "@/app/actions/operational-actions";
import { Button, Input, Textarea } from "@/components/ui";
import { getEngagementRateByReach } from "@/lib/performance";

type Publication = {
  id: string;
  content_id: string;
  client_id: string;
  platform: string;
  published_at: string | null;
  post_url: string | null;
  title: string;
  content_type: string;
  client_name: string;
};

const metrics = ["reach", "impressions", "views", "likes", "comments", "shares", "saves"] as const;
type MetricValues = Record<(typeof metrics)[number], number | null>;

export function PerformanceRecordDialog({ publications, loadError = false }: { publications: Publication[]; loadError?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState<MetricValues>({
    reach: null,
    impressions: null,
    views: null,
    likes: null,
    comments: null,
    shares: null,
    saves: null,
  });
  const rate = getEngagementRateByReach(values);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && element?.open) element.close();
    }
    element.addEventListener("keydown", closeOnEscape);
    return () => element.removeEventListener("keydown", closeOnEscape);
  }, []);

  function updateMetric(name: (typeof metrics)[number], value: string) {
    setValues(current => ({ ...current, [name]: value === "" ? null : Number(value) }));
  }

  return <>
    <Button variant="primary" className="performance-record-trigger" onClick={() => dialog.current?.showModal()}>
      <span aria-hidden="true">+</span> Record Performance
    </Button>
    <dialog ref={dialog} className="performance-record-dialog" aria-labelledby="performance-record-title">
      <div className="performance-record-drawer">
        <header className="performance-record-heading">
          <div>
            <p className="performance-eyebrow">PUBLICATION MEASUREMENT</p>
            <h2 id="performance-record-title">Record Performance</h2>
            <p>Save a new snapshot for a published content schedule. Earlier measurements remain unchanged.</p>
          </div>
          <Button className="performance-record-close" aria-label="Close dialog" onClick={() => dialog.current?.close()}>×</Button>
        </header>
        {loadError ? <div className="performance-record-empty" role="alert">
          <h3>Publications could not be loaded</h3>
          <p>Check your access and connection before recording a measurement.</p>
        </div> : !publications.length ? <div className="performance-record-empty">
          <h3>No eligible publications</h3>
          <p>Mark a publication as published in Content Planner before recording its performance.</p>
        </div> : <form action={savePerformanceAction} className="performance-record-form">
          <fieldset>
            <legend>Publication</legend>
            <label className="field-wide">Published content and schedule
              <select className="ui-input ui-select" name="content_schedule_id" required defaultValue="">
                <option value="" disabled>Select a published publication</option>
                {publications.map(publication => <option key={publication.id} value={publication.id}>
                  {publication.title} · {publication.content_id} · {publication.platform} · Schedule {publication.id} · {publication.client_name} · {publication.published_at?.slice(0, 10)}
                </option>)}
              </select>
            </label>
            <p className="performance-record-help">Only published schedules are eligible. Content ID and platform are shown for each selection.</p>
            <label className="field-wide">Published URL<Input type="url" name="content_url" placeholder="https://..." /></label>
          </fieldset>
          <fieldset>
            <legend>Measurement</legend>
            <label className="field-wide">Measurement date and time (WIB)<Input type="datetime-local" name="measured_at" /></label>
            {metrics.map(field => <label key={field}>{field[0].toUpperCase() + field.slice(1)}
              <Input type="number" min="0" step="1" name={field} onChange={event => updateMetric(field, event.target.value)} />
            </label>)}
            <div className="performance-record-rate" aria-live="polite">
              <span>Engagement rate by reach</span>
              <strong>{rate === null ? "N/A" : `${rate}%`}</strong>
              <small>(Likes + comments + shares + saves) ÷ reach</small>
            </div>
            <label className="field-wide">Evaluation notes<Textarea name="evaluation_notes" rows={3} maxLength={2000} /></label>
            <input type="hidden" name="measurement_label" value="manual" />
          </fieldset>
          <footer className="performance-record-actions">
            <Button onClick={() => dialog.current?.close()}>Cancel</Button>
            <Button variant="primary" type="submit">Save Performance</Button>
          </footer>
        </form>}
      </div>
    </dialog>
  </>;
}
