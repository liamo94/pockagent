# origin's pre-receive hook in the noreply cases: refuses commits whose author or committer email
# isn't a GitHub noreply address, the way GitHub refuses Liam's private email (GH007).
zero=0000000000000000000000000000000000000000
while read old new ref; do
  [ "$new" = "$zero" ] && continue
  if [ "$old" = "$zero" ]; then commits=$(git rev-list "$new" --not --branches); else commits=$(git rev-list "$old..$new"); fi
  for c in $commits; do
    for e in $(git log -1 --format='%ae %ce' "$c"); do
      case "$e" in
        *@users.noreply.github.com) ;;
        *)
          echo "error: GH007: Your push would publish a private email address." >&2
          echo "You can make your email private at https://github.com/settings/emails" >&2
          exit 1
          ;;
      esac
    done
  done
done
exit 0
