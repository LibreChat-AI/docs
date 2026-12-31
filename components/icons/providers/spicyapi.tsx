import React from 'react'

export default function SpicyAPIIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" className={className} {...props}>
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M64 8L72.5 50.5L120 64L72.5 77.5L64 120L55.5 77.5L8 64L55.5 50.5L64 8ZM64 57.5L57.5 64L64 70.5L70.5 64L64 57.5Z"
      />
    </svg>
  )
}
