# Where the Lambda's logs go. AWS created it on the first run (2026-12-09);
# retention was set by hand with `aws logs put-retention-policy`, now kept here.

import {
  to = aws_cloudwatch_log_group.api
  id = "/aws/lambda/wheresmymoney-api"
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/lambda/wheresmymoney-api" # Lambda always writes to /aws/lambda/<function name>
  retention_in_days = 14                              # default is forever, which slowly costs money
}
