// All money is stored as integer paise.
const whole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 0 })
const exact = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 })

export const toPaise = (rupees) => Math.round(Number(rupees) * 100)

export const formatINR = (paise) => (paise % 100 === 0 ? whole : exact).format(paise / 100)
