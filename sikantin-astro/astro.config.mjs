// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
	site: 'https://sikantin.cloud.uym.ac.id',
	output: 'server',
	adapter: node({ mode: 'standalone' }),
	redirects: {
		'/index.html': '/',
		'/login.html': '/login',
		'/dashboard.html': '/dashboard',
		'/profile.html': '/profile',
		'/admin-dashboard.html': '/admin/dashboard',
		'/tenant-dashboard.html': '/tenant-dashboard',
		'/tenant-login.html': '/tenant-login',
	},
	vite: {
		plugins: [tailwindcss()],
		server: {
			allowedHosts: [
				'.trycloudflare.com',
				'.ngrok-free.dev',
				'localhost'
			]
		}
	},
});