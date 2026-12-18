import React from 'react'

export default function VoraIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="4 4 40 40" className={className} {...props}>
      <path fill="currentColor" d="M7 8h10L24 28.364 20 40h-1Z" />
      <path fill="currentColor" fillOpacity="0.5" d="M41 8H31L20 40h8.5Z" />
    </svg>
  )
}
