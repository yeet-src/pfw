FROM python:3.13-alpine
RUN apk add --no-cache openssh-client
COPY exporter.py /exporter.py
EXPOSE 9478
CMD ["python3", "-u", "/exporter.py"]
