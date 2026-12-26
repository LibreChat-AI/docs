import React from 'react'

// Monochrome mark from https://github.com/simple-icons/simple-icons/blob/develop/icons/vercel.svg (CC0-1.0)
export default function VercelIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className={className} {...props}>
      <path fill="currentColor" d="m12 1.608 12 20.784H0Z" />
    </svg>
  )
}
