import React from 'react'
// Import logo for PDF embedding (Vite will inline as base64 or URL)
import kushwahaLogo from '@/assets/kushwaha-logo.png'

/**
 * Reusable branded header for all printable/PDF components.
 * Uses inline styles only — Tailwind does not apply inside react-to-print output.
 */
export function PrintBrandingHeader() {
  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      gap: '14px',
      borderBottom: '2px solid #1a1a2e',
      paddingBottom: '14px',
      marginBottom: '20px',
    }}>
      <img
        src={kushwahaLogo}
        alt="Kushwaha Borwell"
        style={{
          height: '64px',
          width: '64px',
          objectFit: 'contain',
          borderRadius: '6px',
          flexShrink: 0,
        }}
      />
      <div>
        <div style={{ fontSize: '22px', fontWeight: 'bold', color: '#1a1a2e', lineHeight: 1.2 }}>
          Kushwaha Borwell
        </div>
        <div style={{ fontSize: '13px', color: '#555', marginTop: '2px' }}>
          कुशवाह बोरवेल &nbsp;|&nbsp; Borewell Drilling Services
        </div>
      </div>
    </div>
  )
}

/**
 * Reusable branded footer for all printable/PDF components.
 */
export function PrintBrandingFooter() {
  return (
    <div style={{
      borderTop: '1px solid #ccc',
      paddingTop: '10px',
      marginTop: '24px',
      textAlign: 'center',
      fontSize: '11px',
      color: '#888',
    }}>
      Kushwaha Borwell — Borewell Drilling Management System &nbsp;|&nbsp; कुशवाह बोरवेल
    </div>
  )
}
