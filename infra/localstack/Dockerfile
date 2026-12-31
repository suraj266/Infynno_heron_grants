# LocalStack with scripts that keep its files when it restarts. They are copied into the image
# instead of being mounted, because they have to be executable, and that mark is easily lost when a
# repository is edited on Windows.

FROM localstack/localstack:4.4@sha256:b52c16663c70b7234f217cb993a339b46686e30a1a5d9279cb5feeb2202f837c
COPY --chmod=755 entrypoint.sh save-files.sh watch-files.sh /usr/local/bin/
COPY --chmod=755 init-s3.sh /etc/localstack/init/ready.d/init-s3.sh
ENTRYPOINT ["entrypoint.sh"]
