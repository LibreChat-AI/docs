import React from 'react'

export default function VoightIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className={className} {...props}>
      <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="butt" fill="none">
        <line x1="3.7" y1="3" x2="20.3" y2="3" />
        <line x1="2.8" y1="4.5" x2="11" y2="19" />
        <line x1="21.2" y1="4.5" x2="13" y2="19" />
      </g>
    </svg>
  )
}
