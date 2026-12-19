import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

interface ServiceIncidentCount {
  service: string
  count: number
}

export default function ServiceIncidentChart({
  data,
}: {
  data: ServiceIncidentCount[]
}) {
  return (
    <div className="chart-wrap">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 16, right: 12, left: -18, bottom: 4 }}>
          <defs>
            <linearGradient id="serviceIncidentFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#087f5b" />
              <stop offset="100%" stopColor="#b8d7c5" />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#e4e3df" strokeDasharray="3 5" vertical={false} />
          <XAxis dataKey="service" axisLine={false} tickLine={false} tick={{ fill: '#78818b', fontSize: 10 }} />
          <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#78818b', fontSize: 9 }} />
          <Tooltip cursor={{ fill: '#edf3ee' }} contentStyle={{ borderRadius: 12, border: '1px solid #e4e3df', background: '#fffefa', color: '#14264a', fontSize: 10 }} />
          <Bar dataKey="count" name="Incidents" fill="url(#serviceIncidentFill)" radius={[7, 7, 0, 0]} maxBarSize={38} isAnimationActive animationDuration={1400} animationEasing="ease-in-out" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
