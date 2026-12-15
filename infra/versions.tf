terraform {
  required_version = ">= 1.5" # import blocks need 1.5+

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = "ap-southeast-1"
  # no profile: uses [default] in ~/.aws/config (SSO). Run `aws sso login` first.

  default_tags {
    tags = {
      project = "wheresmymoney"
    }
  }
}
