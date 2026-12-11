import React from 'react'

export default function InpherioIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" className={className} {...props}>
      <circle cx="32" cy="32" r="17" fill="none" stroke="currentColor" strokeWidth="6" />
      <path d="M32 5v54" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
    </svg>
  )
}
