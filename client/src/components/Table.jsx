// columns: [{ key, header, align: 'right', render: (row) => node }]
export default function Table({ columns, rows, rowKey = 'id', caption }) {
  const align = (column) => (column.align === 'right' ? 'text-right' : 'text-left')
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className={`px-3 py-2 font-semibold ${align(column)}`}>{column.header}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={row[rowKey]} className="hover:bg-slate-50">
              {columns.map((column) => (
                <td key={column.key} className={`px-3 py-2.5 ${align(column)}`}>
                  {column.render ? column.render(row) : row[column.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
