import React from 'react'

export default function BullModelIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className={className} {...props}>
      <path
        fill="currentColor"
        d="M4.2 5.4c1.2 2.9 3.6 4.6 7.8 4.6s6.6-1.7 7.8-4.6c.9 2.5.1 5.4-2.1 6.8l1.2 2.7L12 19.8l-6.9-4.9 1.2-2.7c-2.2-1.4-3-4.3-2.1-6.8zm4.9 8.1a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm5.8 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2z"
      />
    </svg>
  )
}
