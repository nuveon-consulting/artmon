import { useLayoutEffect, useRef } from "react";
import { bindCharts } from "./charts";

export function ChartPanel({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    bindCharts();
  }, [html]);

  return <div ref={ref} className="charts" dangerouslySetInnerHTML={{ __html: html }} />;
}
