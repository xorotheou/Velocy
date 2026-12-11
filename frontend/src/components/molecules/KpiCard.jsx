import CardSurface from '../atoms/CardSurface'; export default function KpiCard({label,value}){ return <CardSurface className="kpiCard"><small>{label}</small><strong>{value}</strong></CardSurface>; }
