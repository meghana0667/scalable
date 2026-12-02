FROM nginx:1.25-alpine
# nginx:1.25-alpine chosen: ~25MB image — nginx needs no Node runtime.
# Alpine variant has the same nginx feature set with a much smaller footprint.
COPY nginx.conf /etc/nginx/nginx.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
