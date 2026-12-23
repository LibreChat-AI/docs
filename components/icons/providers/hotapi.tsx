import React from 'react'

export default function HotAPIIcon({ className, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className={className} {...props}>
      <path
        fill="currentColor"
        d="M12.6 2.2c.4 2.4-.9 4.5-2.6 6.2-.5-1.2-.6-2.4-.3-3.6C6.9 7.1 5 10.4 5 13.7 5 18 8.2 21.5 12.2 21.5c4.1 0 6.8-3.1 6.8-7.2 0-4.9-3.1-9.3-6.4-12.1zm-.3 16.6c-1.8 0-3.1-1.3-3.1-3.1 0-1.6 1.2-2.7 2.4-3.9.4 1 .9 1.8 1.7 2.4.7.5 1.3 1.2 1.3 2.1 0 1.4-1 2.5-2.3 2.5z"
      />
    </svg>
  )
}
