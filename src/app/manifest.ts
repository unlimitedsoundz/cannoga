import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: 'Cannoga College',
        short_name: 'Cannoga College',
        description: 'Cannoga College is a private career college in Ottawa, Ontario, Canada offering accredited certificate, diploma, and advanced diploma programs.',
        start_url: '/',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#0a151a',
        icons: [
            {
                src: '/icon-48.png',
                sizes: '48x48',
                type: 'image/png',
            },
            {
                src: '/icon-192.png',
                sizes: '192x192',
                type: 'image/png',
            },
        ],
    };
}
